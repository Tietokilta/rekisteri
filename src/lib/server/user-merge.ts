import { and, eq, inArray, notInArray } from "drizzle-orm";
import { getTableConfig, type PgColumn, type PgTable } from "drizzle-orm/pg-core";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import * as table from "#lib/server/db/schema.js";
import type { relations } from "#lib/server/db/relations.js";
import { findBlockingMergeConflicts } from "#lib/shared/membership-years.js";
import { verifiedSecondaryEmail } from "#lib/server/auth/secondary-email.js";
import { hasGroupAssignments } from "#lib/server/groups.js";

type Db = PostgresJsDatabase<typeof relations>;
type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];
type User = table.User;

/**
 * How each `user` column is merged. "Primary" is the account whose email the admin keeps, which is not
 * always the row that survives (see {@link survivingAccount}).
 */
type ColumnRule<T> =
  | { kind: "keep-primary" }
  | { kind: "prefer-non-empty"; isEmpty?: (value: T) => boolean }
  | { kind: "combine"; combine: (primary: T, secondary: T) => T }
  | { kind: "ignore"; reason: string };

// `satisfies` makes `pnpm check` fail when a user column has no rule
const USER_COLUMN_RULES = {
  id: { kind: "ignore", reason: "The surviving row keeps its id, which apps receive as sub" },
  email: { kind: "keep-primary" }, // The secondary's email becomes a verified secondary email
  adminRole: { kind: "keep-primary" },
  firstNames: { kind: "prefer-non-empty" },
  lastName: { kind: "prefer-non-empty" },
  preferredName: { kind: "prefer-non-empty" },
  homeMunicipality: { kind: "prefer-non-empty" },
  preferredLanguage: { kind: "prefer-non-empty", isEmpty: (value) => value === "unspecified" },
  isAllowedEmails: { kind: "combine", combine: (primary, secondary) => primary || secondary },
  stripeCustomerId: { kind: "prefer-non-empty" },
  qrToken: { kind: "prefer-non-empty" },
  lastActiveAt: { kind: "combine", combine: (primary, secondary) => latest(primary, secondary) },
  createdAt: { kind: "combine", combine: (primary, secondary) => (primary < secondary ? primary : secondary) },
  updatedAt: { kind: "ignore", reason: "Set on write" },
} satisfies { [K in keyof User]: ColumnRule<User[K]> };

function latest(a: Date | null, b: Date | null) {
  if (!a || !b) return a ?? b;
  return a > b ? a : b;
}

const isBlank = (value: unknown) => value === null || value === undefined || value === "";

/** The column values the surviving row gets, whichever row that is. */
export function mergeUserColumns(primary: User, secondary: User): Partial<User> {
  const merged: Record<string, unknown> = {};
  const rules = Object.entries(USER_COLUMN_RULES) as unknown as [keyof User, ColumnRule<unknown>][];
  for (const [column, rule] of rules) {
    const primaryValue = primary[column];
    const secondaryValue = secondary[column];
    if (rule.kind === "keep-primary") merged[column] = primaryValue;
    else if (rule.kind === "prefer-non-empty")
      merged[column] = (rule.isEmpty ?? isBlank)(primaryValue) ? secondaryValue : primaryValue;
    else if (rule.kind === "combine") merged[column] = rule.combine(primaryValue, secondaryValue);
  }
  return merged;
}

type MoveResult = { label: string; ids: string[] };

/** How each column that references `user.id` is merged. tests/user-merge.test.ts checks this against the schema. */
type ReferenceRule =
  | { kind: "move"; column: PgColumn; run: (tx: Tx, fromUserId: string, toUserId: string) => Promise<MoveResult> }
  | { kind: "custom"; column: PgColumn; reason: string }
  | { kind: "ignore"; column: PgColumn; reason: string };

function move<T extends PgTable & { id: PgColumn }>(target: T, key: keyof T & string) {
  const column = target[key] as PgColumn;
  return {
    kind: "move",
    column,
    run: async (tx, fromUserId, toUserId) => {
      const rows = await tx
        .update(target)
        .set({ [key]: toUserId } as never)
        .where(eq(column, fromUserId))
        .returning({ id: target.id });
      return { label: `${getTableConfig(target).name}.${key}`, ids: rows.map((row) => String(row.id)) };
    },
  } satisfies ReferenceRule;
}

export const USER_REFERENCE_RULES: ReferenceRule[] = [
  {
    kind: "custom",
    column: table.session.userId,
    reason:
      "Both accounts are signed out, so no login to either opens the merged account. App sign-ins need one too (provider.ts)",
  },
  move(table.passkey, "userId"),
  {
    kind: "custom",
    column: table.secondaryEmail.userId,
    reason: "One row per user and address: mergeSecondaryEmails keeps one row for an address both accounts have",
  },
  move(table.member, "userId"),
  {
    kind: "custom",
    column: table.groupAssignment.userId,
    reason: "Any assignment on either account blocks merging, including assignments in archived groups",
  },
  move(table.auditLog, "userId"),
  move(table.meeting, "createdBy"),
  move(table.meetingRecess, "startedBy"),
  move(table.meetingRecess, "endedBy"),
  move(table.meetingRecess, "cancelledBy"),
  move(table.meetingAttendanceEvent, "actorId"),
  move(table.meetingAttendanceEventCorrection, "actorId"),
  {
    kind: "custom",
    column: table.meetingAttendee.userId,
    reason: "One attendee per meeting and user: mergeMeetingAttendance folds a shared meeting into one attendee",
  },
  {
    kind: "custom",
    column: table.oidcConsent.userId,
    reason: "Never moved: the account that has used apps survives, and the merge is blocked if both have",
  },
  {
    kind: "ignore",
    column: table.oidcEntity.userId,
    reason:
      "The removed account has no app consents, so its rows are only sign-in interactions and provider sessions; they cascade",
  },
  {
    kind: "ignore",
    column: table.userMergeDismissal.userAId,
    reason:
      "Dismissed merge suggestions of the removed account cascade; the pair can be dismissed again for the survivor",
  },
  {
    kind: "ignore",
    column: table.userMergeDismissal.userBId,
    reason:
      "Dismissed merge suggestions of the removed account cascade; the pair can be dismissed again for the survivor",
  },
  {
    kind: "ignore",
    column: table.userMergeDismissal.dismissedBy,
    reason: "Set to null with the removed account; it only records which admin dismissed a suggestion",
  },
];

type UserMergeBlock =
  | { kind: "group-assignments" }
  | { kind: "overlapping-membership"; membershipTypeId: string; startTime: Date; endTime: Date }
  | { kind: "both-used-apps"; primaryApps: string[]; secondaryApps: string[] }
  | { kind: "not-found"; account: "primary" | "secondary" }
  | { kind: "email-mismatch"; account: "primary" | "secondary" }
  | { kind: "last-admin" };

export class UserMergeBlockedError extends Error {
  readonly block: UserMergeBlock;
  constructor(block: UserMergeBlock) {
    super(`User merge blocked: ${block.kind}`);
    this.block = block;
  }
}

/**
 * Names of the OIDC apps each user has signed in to, keyed by user id. Revoking access deletes the
 * consent but the app still knows the `sub`, so app sign-ins recorded in the audit log count too.
 */
const APP_USE_ACTIONS = ["oidc_consent.create", "oidc_entity.create"];

export async function appsUsedBy(db: Db | Tx, userIds: string[]) {
  const [consents, auditedConsents] = await Promise.all([
    db
      .select({ userId: table.oidcConsent.userId, name: table.oidcClient.name })
      .from(table.oidcConsent)
      .innerJoin(table.oidcClient, eq(table.oidcClient.clientId, table.oidcConsent.clientId))
      .where(inArray(table.oidcConsent.userId, userIds)),
    db
      .selectDistinct({ userId: table.auditLog.userId, name: table.oidcClient.name })
      .from(table.auditLog)
      .innerJoin(table.oidcClient, eq(table.oidcClient.clientId, table.auditLog.targetId))
      .where(and(inArray(table.auditLog.action, APP_USE_ACTIONS), inArray(table.auditLog.userId, userIds))),
  ]);
  const apps = new Map(userIds.map((id) => [id, new Set<string>()]));
  for (const row of [...consents, ...auditedConsents]) if (row.userId) apps.get(row.userId)?.add(row.name);
  return new Map([...apps].map(([userId, names]) => [userId, [...names].toSorted()]));
}

/**
 * Apps know a user by their id (`sub`), so the account that has used apps keeps its row. Returns the
 * surviving user's id, or throws when both accounts have used apps.
 */
function survivingAccount(primaryId: string, secondaryId: string, apps: Map<string, string[]>) {
  const primaryApps = apps.get(primaryId) ?? [];
  const secondaryApps = apps.get(secondaryId) ?? [];
  if (primaryApps.length > 0 && secondaryApps.length > 0) {
    throw new UserMergeBlockedError({ kind: "both-used-apps", primaryApps, secondaryApps });
  }
  return secondaryApps.length > 0 ? secondaryId : primaryId;
}

async function assertNoOverlappingMemberships(tx: Tx, primaryUserId: string, secondaryUserId: string) {
  const members = await tx.query.member.findMany({
    where: { userId: { in: [primaryUserId, secondaryUserId] } },
    with: { membership: true },
  });
  const [conflict] = findBlockingMergeConflicts(
    members.filter((member) => member.userId === primaryUserId),
    members.filter((member) => member.userId === secondaryUserId),
  );
  if (conflict) {
    const { membership } = conflict.secondary;
    throw new UserMergeBlockedError({
      kind: "overlapping-membership",
      membershipTypeId: membership.membershipTypeId,
      startTime: membership.startTime,
      endTime: membership.endTime,
    });
  }
}

type MergeUsersInput = {
  /** The account whose email stays primary */
  primaryUserId: string;
  secondaryUserId: string;
  /** The emails the admin typed in, checked against the accounts once they are locked */
  confirmedEmails: { primary: string; secondary: string };
  actor: { userId: string; ipAddress?: string; userAgent?: string };
};

/**
 * Merges two accounts into one and records an undoable `user.merge` audit entry. Every column that
 * references a user is handled by {@link USER_REFERENCE_RULES}, every user column by {@link USER_COLUMN_RULES}.
 */
export async function mergeUsers(db: Db, { primaryUserId, secondaryUserId, confirmedEmails, actor }: MergeUsersInput) {
  if (primaryUserId === secondaryUserId) throw new Error("Cannot merge a user with themselves");

  return db.transaction(async (tx) => {
    const users = await tx
      .select()
      .from(table.user)
      .where(inArray(table.user.id, [primaryUserId, secondaryUserId]))
      .orderBy(table.user.id)
      .for("update");
    const primary = users.find((user) => user.id === primaryUserId);
    const secondary = users.find((user) => user.id === secondaryUserId);
    if (!primary) throw new UserMergeBlockedError({ kind: "not-found", account: "primary" });
    if (!secondary) throw new UserMergeBlockedError({ kind: "not-found", account: "secondary" });
    if (!sameEmail(primary.email, confirmedEmails.primary)) {
      throw new UserMergeBlockedError({ kind: "email-mismatch", account: "primary" });
    }
    if (!sameEmail(secondary.email, confirmedEmails.secondary)) {
      throw new UserMergeBlockedError({ kind: "email-mismatch", account: "secondary" });
    }

    // The survivor gets the primary's role, so merging the only admin away would leave none
    if (secondary.adminRole === "admin" && primary.adminRole !== "admin") {
      const [otherAdmin] = await tx
        .select({ id: table.user.id })
        .from(table.user)
        .where(and(eq(table.user.adminRole, "admin"), notInArray(table.user.id, [primaryUserId, secondaryUserId])))
        .limit(1);
      if (!otherAdmin) throw new UserMergeBlockedError({ kind: "last-admin" });
    }
    if (await hasGroupAssignments(tx, [primaryUserId, secondaryUserId])) {
      throw new UserMergeBlockedError({ kind: "group-assignments" });
    }
    await assertNoOverlappingMemberships(tx, primaryUserId, secondaryUserId);
    const apps = await appsUsedBy(tx, [primaryUserId, secondaryUserId]);
    const survivorId = survivingAccount(primaryUserId, secondaryUserId, apps);
    const [survivor, removed] = survivorId === primaryUserId ? [primary, secondary] : [secondary, primary];

    const signedOutSessions = await tx
      .delete(table.session)
      .where(inArray(table.session.userId, [primaryUserId, secondaryUserId]))
      .returning({ id: table.session.id });
    const moved: Record<string, string[]> = {};
    const secondaryEmails = await mergeSecondaryEmails(tx, survivor.id, removed.id, [primary.email, secondary.email]);
    if (secondaryEmails.movedIds.length > 0) moved["secondary_email.userId"] = secondaryEmails.movedIds;
    const meetingAttendance = await mergeMeetingAttendance(tx, survivor.id, removed.id);
    for (const rule of USER_REFERENCE_RULES) {
      if (rule.kind !== "move") continue;
      const { label, ids } = await rule.run(tx, removed.id, survivor.id);
      if (ids.length > 0) moved[label] = ids;
    }

    // Delete first so the survivor can take over the removed row's unique email and QR token
    await tx.delete(table.user).where(eq(table.user.id, removed.id));
    await tx.update(table.user).set(mergeUserColumns(primary, secondary)).where(eq(table.user.id, survivor.id));

    // Expires like any verified address on its domain (aalto.fi after 6 months)
    const addedSecondaryEmail = verifiedSecondaryEmail(survivor.id, secondary.email);
    await tx.insert(table.secondaryEmail).values(addedSecondaryEmail);

    await tx.insert(table.auditLog).values({
      id: crypto.randomUUID(),
      // An admin merging their own account away now lives on as the survivor
      userId: actor.userId === removed.id ? survivor.id : actor.userId,
      action: "user.merge",
      targetType: "user",
      targetId: survivor.id,
      metadata: {
        primaryUserEmail: primary.email,
        secondaryUserEmail: secondary.email,
        secondaryUserId,
        survivingUserId: survivor.id,
        removedUserId: removed.id,
        // Enough to undo by hand: both rows as they were, and every row that changed owner
        // QR tokens are left out: they work as membership proof, and a restored account gets a new one
        snapshot: { removedUser: withoutQrToken(removed), survivingUserBefore: withoutQrToken(survivor) },
        moved,
        signedOutSessionsCount: signedOutSessions.length,
        droppedSecondaryEmails: secondaryEmails.dropped,
        meetingAttendance,
        addedSecondaryEmailId: addedSecondaryEmail.id,
      },
      ipAddress: actor.ipAddress,
      userAgent: actor.userAgent,
    });

    return { survivingUserId: survivor.id, removedUserId: removed.id };
  });
}

/**
 * Moves the removed account's secondary emails. An address both accounts have keeps one row, the
 * verified one if either is. Rows for either login email go: the primary's stays the login email, and
 * the secondary's is re-added verified.
 */
async function mergeSecondaryEmails(tx: Tx, survivorId: string, removedId: string, loginEmails: string[]) {
  const isLoginEmail = (email: string) => loginEmails.some((loginEmail) => sameEmail(email, loginEmail));
  const rows = await tx
    .select()
    .from(table.secondaryEmail)
    .where(inArray(table.secondaryEmail.userId, [survivorId, removedId]))
    .for("update");
  const survivorByEmail = new Map(rows.filter((row) => row.userId === survivorId).map((row) => [row.email, row]));
  const dropped = rows.filter((row) => isLoginEmail(row.email));
  for (const row of rows) {
    const existing = survivorByEmail.get(row.email);
    if (row.userId !== removedId || !existing || isLoginEmail(row.email)) continue;
    dropped.push(existing.verifiedAt || !row.verifiedAt ? row : existing);
  }
  if (dropped.length > 0) {
    await tx.delete(table.secondaryEmail).where(
      inArray(
        table.secondaryEmail.id,
        dropped.map((row) => row.id),
      ),
    );
  }
  const movedRows = await tx
    .update(table.secondaryEmail)
    .set({ userId: survivorId })
    .where(eq(table.secondaryEmail.userId, removedId))
    .returning({ id: table.secondaryEmail.id });
  return { movedIds: movedRows.map((row) => row.id), dropped };
}

/** Moves the removed account's meeting attendees, folding meetings both accounts attended into the survivor's attendee. */
async function mergeMeetingAttendance(tx: Tx, survivorId: string, removedId: string) {
  const [removedAttendees, survivorAttendees] = await Promise.all([
    tx.query.meetingAttendee.findMany({ where: { userId: removedId } }),
    tx.query.meetingAttendee.findMany({ where: { userId: survivorId } }),
  ]);
  const survivorByMeeting = new Map(survivorAttendees.map((attendee) => [attendee.meetingId, attendee.id]));
  const movedAttendeeIds: string[] = [];
  const consolidated = [];
  for (const attendee of removedAttendees) {
    const into = survivorByMeeting.get(attendee.meetingId);
    if (!into) {
      await tx
        .update(table.meetingAttendee)
        .set({ userId: survivorId })
        .where(eq(table.meetingAttendee.id, attendee.id));
      movedAttendeeIds.push(attendee.id);
      continue;
    }
    const events = await tx
      .update(table.meetingAttendanceEvent)
      .set({ attendeeId: into })
      .where(eq(table.meetingAttendanceEvent.attendeeId, attendee.id))
      .returning({ id: table.meetingAttendanceEvent.id });
    const corrections = await tx
      .update(table.meetingAttendanceEventCorrection)
      .set({ attendeeId: into })
      .where(eq(table.meetingAttendanceEventCorrection.attendeeId, attendee.id))
      .returning({ id: table.meetingAttendanceEventCorrection.id });
    await tx.delete(table.meetingAttendee).where(eq(table.meetingAttendee.id, attendee.id));
    consolidated.push({
      attendee,
      into,
      eventIds: events.map((event) => event.id),
      correctionIds: corrections.map((correction) => correction.id),
    });
  }
  return { movedAttendeeIds, consolidated };
}

const sameEmail = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

function withoutQrToken({ qrToken: _qrToken, ...user }: User) {
  return user;
}
