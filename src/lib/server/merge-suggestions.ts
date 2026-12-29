import { eq, isNotNull } from "drizzle-orm";
import type { PostgresJsDatabase, PostgresJsTransaction } from "drizzle-orm/postgres-js";
import type { Schema } from "#lib/server/db/index.js";
import * as table from "#lib/server/db/schema.js";
import { findBlockingMergeConflicts } from "#lib/shared/membership-years.js";
import type { AdminRole, MemberStatus } from "#lib/shared/enums.js";

type Executor = PostgresJsDatabase<Schema> | PostgresJsTransaction<Schema>;

/** Two accounts that probably belong to the same person, with the evidence. */
export type MergeSuggestion = {
  /** The account to keep (see keepFirst) */
  primaryUserId: string;
  secondaryUserId: string;
  /** Same first given name and last name, ignoring case and extra given names */
  sameName: boolean;
  /** Addresses both accounts have, primary or verified secondary: almost certainly the same person */
  sharedAddresses: string[];
  /** Local parts both accounts have, other than those of shared addresses */
  sharedLocalParts: string[];
  /** Accounts with this name, when the name matched; over 2 means a common name */
  nameCount: number | null;
  /** Both held the same membership as active or pending: likely two different people */
  pastOverlap: boolean;
  /** Both accounts currently hold different active memberships */
  differentActiveMemberships: boolean;
  /** Only one account holds this period's membership, and the other was a member before */
  blocksRenewal: boolean;
  /** Which account in the pair has not renewed, when blocksRenewal is true */
  unrenewedAccount: "primary" | "secondary" | null;
  /** Matched only by the email local part, which addresses like info@ share by chance */
  weak: boolean;
};

/** Statuses that count as holding the current period's membership. */
const CURRENT_STATUSES: ReadonlySet<MemberStatus> = new Set(["active", "awaiting_approval"]);

/** Statuses that mean the account was a member: still active, or resigned since. */
const PAST_MEMBER_STATUSES: ReadonlySet<MemberStatus> = new Set(["active", "resigned"]);

/** Local parts shared by more accounts than this are too common to suggest anything. */
const MAX_LOCAL_PART_GROUP = 5;

/** Names shared by more accounts than this are too common to pair on the name alone. */
const MAX_NAME_GROUP = 10;

/** The pair in the order the dismissal table stores it. */
export function canonicalUserPair(a: string, b: string): [string, string] {
  return a < b ? [a, b] : [b, a];
}

/**
 * Records a pair as "not the same person", so it isn't suggested again. When either account is gone,
 * another admin merged or deleted it meanwhile and the pair is already resolved, so this returns quietly.
 */
export async function recordMergeDismissal(executor: Executor, userA: string, userB: string, dismissedBy: string) {
  const [userAId, userBId] = canonicalUserPair(userA, userB);
  try {
    await executor.insert(table.userMergeDismissal).values({ userAId, userBId, dismissedBy }).onConflictDoNothing();
  } catch (error) {
    // Only a missing pair account means resolved; a missing admin is still an error
    if (!PAIR_FOREIGN_KEYS.has(violatedForeignKey(error) ?? "")) throw error;
  }
}

const PAIR_FOREIGN_KEYS = new Set([
  "user_merge_dismissal_user_a_id_user_id_fkey",
  "user_merge_dismissal_user_b_id_user_id_fkey",
]);

/** The constraint of a Postgres foreign-key violation (23503), which drizzle wraps in `cause`. */
function violatedForeignKey(error: unknown) {
  for (let e = error; e && typeof e === "object"; e = (e as { cause?: unknown }).cause) {
    const { code, constraint_name } = e as { code?: unknown; constraint_name?: unknown };
    if (code === "23503") return typeof constraint_name === "string" ? constraint_name : null;
  }
  return null;
}

function normalize(value: string | null) {
  return (value ?? "").trim().replaceAll(/\s+/g, " ").toLowerCase();
}

/** "first-given-name last-name", or null when either is missing. */
function nameKey(firstNames: string | null, lastName: string | null) {
  const first = normalize(firstNames).split(" ", 1)[0];
  const last = normalize(lastName);
  return first && last ? `${first} ${last}` : null;
}

/**
 * Pairs of accounts that likely belong to the same person, most urgent first, without dismissed pairs.
 *
 * Accounts match by the same first given name and last name, an address both have, or the same
 * email local part, comparing each account's primary email and verified, unexpired secondary emails.
 * Pairs that block a renewal come first; within them, stronger evidence ranks higher, and a
 * common name or a membership both accounts held ranks lower.
 */
export async function findMergeSuggestions(executor: Executor, now = new Date()): Promise<MergeSuggestion[]> {
  const [users, secondaryEmails, members, dismissals] = await Promise.all([
    executor
      .select({
        id: table.user.id,
        email: table.user.email,
        firstNames: table.user.firstNames,
        lastName: table.user.lastName,
        adminRole: table.user.adminRole,
        lastActiveAt: table.user.lastActiveAt,
        createdAt: table.user.createdAt,
      })
      .from(table.user),
    executor
      .select({
        userId: table.secondaryEmail.userId,
        email: table.secondaryEmail.email,
        verifiedAt: table.secondaryEmail.verifiedAt,
        expiresAt: table.secondaryEmail.expiresAt,
      })
      .from(table.secondaryEmail),
    executor
      .select({
        userId: table.member.userId,
        membershipId: table.member.membershipId,
        status: table.member.status,
        startTime: table.membership.startTime,
        endTime: table.membership.endTime,
      })
      .from(table.member)
      .innerJoin(table.membership, eq(table.member.membershipId, table.membership.id))
      .where(isNotNull(table.member.userId)),
    executor
      .select({ userAId: table.userMergeDismissal.userAId, userBId: table.userMergeDismissal.userBId })
      .from(table.userMergeDismissal),
  ]);

  const usersById = new Map(users.map((u) => [u.id, u]));
  const membersByUser = Map.groupBy(members, (m) => m.userId ?? "");
  const holdsCurrent = new Set(
    members
      .filter((m) => m.userId && CURRENT_STATUSES.has(m.status) && m.startTime <= now && m.endTime > now)
      .map((m) => m.userId),
  );
  const activeCurrentByUser = Map.groupBy(
    members.filter((m) => m.userId && m.status === "active" && m.startTime <= now && m.endTime > now),
    (m) => m.userId ?? "",
  );
  // Was a member before now: held a membership that had started, whether still active or resigned
  const wasMember = (userId: string) =>
    membersByUser.get(userId)?.some((m) => PAST_MEMBER_STATUSES.has(m.status) && m.startTime <= now) ?? false;
  // Only verified, unexpired addresses are evidence: an expired one may belong to someone else by now
  const evidenceEmails = secondaryEmails.filter((e) => e.verifiedAt && (!e.expiresAt || e.expiresAt > now));
  const dismissed = new Set(dismissals.map((d) => `${d.userAId}:${d.userBId}`));

  // Group accounts by each kind of evidence, then pair up every group
  const byName = new Map<string, Set<string>>();
  const byAddress = new Map<string, Set<string>>();
  const byLocalPart = new Map<string, Set<string>>();
  const add = (groups: Map<string, Set<string>>, key: string, userId: string) => {
    const group = groups.get(key) ?? new Set();
    group.add(userId);
    groups.set(key, group);
  };
  for (const u of users) {
    const key = nameKey(u.firstNames, u.lastName);
    if (key) add(byName, key, u.id);
  }
  for (const { userId, email } of [...users.map((u) => ({ userId: u.id, email: u.email })), ...evidenceEmails]) {
    const address = normalize(email);
    add(byAddress, address, userId);
    add(byLocalPart, address.split("@", 1)[0] ?? address, userId);
  }

  type Evidence = { sharedAddresses: Set<string>; sharedLocalParts: Set<string> };
  const pairs = new Map<string, Evidence>();
  const collect = (groups: Map<string, Set<string>>, record: (evidence: Evidence, key: string) => void) => {
    for (const [key, group] of groups) {
      const ids = [...group];
      for (let i = 0; i < ids.length; i++) {
        for (let j = i + 1; j < ids.length; j++) {
          // eslint-disable-next-line @typescript-eslint/no-non-null-assertion -- indices are in range
          const pairKey = canonicalUserPair(ids[i]!, ids[j]!).join(":");
          if (dismissed.has(pairKey)) continue;
          const evidence = pairs.get(pairKey) ?? {
            sharedAddresses: new Set(),
            sharedLocalParts: new Set(),
          };
          record(evidence, key);
          pairs.set(pairKey, evidence);
        }
      }
    }
  };
  // A name or local part shared by many accounts (Matti Virtanen, info@) says little about any one
  // pair and would flood the list, so such groups only count alongside other evidence
  const withoutCrowds = (groups: Map<string, Set<string>>, max: number) =>
    new Map([...groups].filter(([, group]) => group.size <= max));
  // A crowded name only stops creating pairs: same-name evidence is still read for every pair below
  collect(withoutCrowds(byName, MAX_NAME_GROUP), () => {});
  collect(byAddress, (e, address) => e.sharedAddresses.add(address));
  collect(withoutCrowds(byLocalPart, MAX_LOCAL_PART_GROUP), (e, localPart) => e.sharedLocalParts.add(localPart));

  const suggestions: (MergeSuggestion & { rank: number[]; sortName: string })[] = [];
  for (const [pairKey, evidence] of pairs) {
    const [aId, bId] = pairKey.split(":") as [string, string];
    const a = usersById.get(aId);
    const b = usersById.get(bId);
    if (!a || !b) continue;

    const key = nameKey(a.firstNames, a.lastName);
    const sameName = key !== null && key === nameKey(b.firstNames, b.lastName);
    const nameCount = sameName ? (byName.get(key)?.size ?? null) : null;
    const pastOverlap =
      findBlockingMergeConflicts(membersByUser.get(aId) ?? [], membersByUser.get(bId) ?? []).length > 0;
    const aActiveCurrent = activeCurrentByUser.get(aId) ?? [];
    const bActiveCurrent = activeCurrentByUser.get(bId) ?? [];
    const differentActiveMemberships = aActiveCurrent.some((ma) =>
      bActiveCurrent.some((mb) => mb.membershipId !== ma.membershipId),
    );
    // The account without this period's membership must have been a member before, or it has nothing to renew
    const blocksRenewal =
      holdsCurrent.has(aId) !== holdsCurrent.has(bId) && wasMember(holdsCurrent.has(aId) ? bId : aId);
    const sharedAddresses = [...evidence.sharedAddresses].toSorted();
    const coveredLocalParts = new Set(sharedAddresses.map((address) => address.split("@", 1)[0]));
    const sharedLocalParts = [...evidence.sharedLocalParts].filter((l) => !coveredLocalParts.has(l)).toSorted();
    const weak = !sameName && sharedAddresses.length === 0;
    const localMatch = evidence.sharedLocalParts.size > 0;
    // Shared address, then name and local part, then name only, then local part only
    const strength = sharedAddresses.length > 0 ? 0 : sameName && localMatch ? 1 : sameName ? 2 : 3;

    const [primary, secondary] = keepFirst(a, b, holdsCurrent);
    const unrenewedAccount: "primary" | "secondary" | null = blocksRenewal
      ? holdsCurrent.has(primary.id)
        ? "secondary"
        : "primary"
      : null;
    suggestions.push({
      primaryUserId: primary.id,
      secondaryUserId: secondary.id,
      sameName,
      sharedAddresses,
      sharedLocalParts,
      nameCount,
      pastOverlap,
      differentActiveMemberships,
      blocksRenewal,
      unrenewedAccount,
      weak,
      // Only a name shared by more than two accounts counts against a pair; a matching name counts for it
      rank: [
        blocksRenewal ? 0 : 1,
        strength,
        pastOverlap ? 1 : 0,
        nameCount !== null && nameCount > 2 ? nameCount : 0,
        sameName ? 0 : 1,
      ],
      sortName: `${normalize(primary.lastName)} ${normalize(primary.firstNames)} ${primary.email}`,
    });
  }

  return suggestions
    .toSorted((x, y) => compareRanks(x.rank, y.rank) || x.sortName.localeCompare(y.sortName, "fi"))
    .map(({ rank: _rank, sortName: _sortName, ...suggestion }) => suggestion);
}

type Account = { id: string; adminRole: AdminRole; lastActiveAt: Date | null; createdAt: Date };

const ROLE_RANK: Record<AdminRole, number> = { admin: 2, readonly: 1, none: 0 };

/**
 * The account to keep, first in the pair: the one with the higher admin role, since the merge keeps
 * only the kept account's role. Otherwise the account holding this period's membership, else the more
 * recently active, else the older one.
 */
function keepFirst<T extends Account>(a: T, b: T, holdsCurrent: Set<string | null>): [T, T] {
  const role = ROLE_RANK[b.adminRole] - ROLE_RANK[a.adminRole];
  if (role !== 0) return role < 0 ? [a, b] : [b, a];
  if (holdsCurrent.has(a.id) !== holdsCurrent.has(b.id)) return holdsCurrent.has(a.id) ? [a, b] : [b, a];
  const activity = (b.lastActiveAt?.getTime() ?? 0) - (a.lastActiveAt?.getTime() ?? 0);
  if (activity !== 0) return activity < 0 ? [a, b] : [b, a];
  return a.createdAt <= b.createdAt ? [a, b] : [b, a];
}

function compareRanks(x: number[], y: number[]) {
  for (let i = 0; i < x.length; i++) {
    const diff = (x[i] ?? 0) - (y[i] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
}
