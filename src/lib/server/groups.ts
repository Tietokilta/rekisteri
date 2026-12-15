import { error, type RequestEvent } from "@sveltejs/kit";
import { and, eq, inArray, isNull } from "drizzle-orm";
import type { PostgresJsDatabase, PostgresJsTransaction } from "drizzle-orm/postgres-js";
import { getUsersByEmails } from "#lib/server/auth/secondary-email.js";
import { auditFromEvent } from "#lib/server/audit.js";
import { userHasAdminWriteAccess } from "#lib/server/auth/admin.js";
import type { Schema } from "#lib/server/db/index.js";
import { groupAssignment, user, userGroup } from "#lib/server/db/schema.js";
import { getLL } from "#lib/server/i18n.js";

type Db = PostgresJsDatabase<Schema>;
type GroupDetails = { displayName: string; description?: string | null };
export function effectiveGroups(db: Db, userId: string) {
  return db
    .select({ id: userGroup.id, slug: userGroup.slug, displayName: userGroup.displayName })
    .from(groupAssignment)
    .innerJoin(userGroup, eq(groupAssignment.groupId, userGroup.id))
    .where(and(eq(groupAssignment.userId, userId), isNull(userGroup.archivedAt)))
    .orderBy(userGroup.slug);
}

// Merging credentials can grant access even if the group holder's row survives.
export async function hasGroupAssignments(db: Pick<Db, "select">, userIds: string[]) {
  const [assignment] = await db
    .select({ id: groupAssignment.id })
    .from(groupAssignment)
    .where(inArray(groupAssignment.userId, userIds))
    .limit(1);
  return !!assignment;
}

function requireAdmin(event: RequestEvent) {
  if (!event.locals.session || !userHasAdminWriteAccess(event.locals.user)) {
    error(404, getLL(event.locals.locale).error.resourceNotFound());
  }
}

export async function createGroup(
  db: Db,
  event: RequestEvent,
  { slug, displayName, description }: GroupDetails & { slug: string },
) {
  requireAdmin(event);
  return db.transaction(async (tx) => {
    const id = crypto.randomUUID();
    const [group] = await tx.insert(userGroup).values({ id, slug, displayName, description }).returning();
    await auditFromEvent(event, "group.create", { targetType: "group", targetId: id, metadata: { group } }, tx);
    return id;
  });
}

export async function updateGroup(
  db: Db,
  event: RequestEvent,
  id: string,
  change: GroupDetails | { archived: boolean },
) {
  requireAdmin(event);
  return db.transaction(async (tx) => {
    const [before] = await tx.select().from(userGroup).where(eq(userGroup.id, id)).for("update");
    if (!before) error(404, getLL(event.locals.locale).error.resourceNotFound());
    const archive = "archived" in change;
    if (archive && change.archived === !!before.archivedAt) return;
    const [after] = await tx
      .update(userGroup)
      .set(
        archive
          ? { archivedAt: change.archived ? new Date() : null }
          : { displayName: change.displayName, description: change.description },
      )
      .where(eq(userGroup.id, id))
      .returning();
    const action = archive ? (change.archived ? "group.archive" : "group.restore") : "group.update";
    await auditFromEvent(event, action, { targetType: "group", targetId: id, metadata: { before, after } }, tx);
  });
}

async function lockActiveGroup(tx: PostgresJsTransaction<Schema>, event: RequestEvent, groupId: string) {
  const [group] = await tx
    .select({ id: userGroup.id })
    .from(userGroup)
    .where(and(eq(userGroup.id, groupId), isNull(userGroup.archivedAt)))
    .for("update");
  if (!group) error(404, getLL(event.locals.locale).error.resourceNotFound());
}

export async function assignGroup(
  db: Db,
  event: RequestEvent,
  { groupId, userId }: { groupId: string; userId: string },
) {
  requireAdmin(event);
  return db.transaction(async (tx) => {
    await lockActiveGroup(tx, event, groupId);
    const [id] = await insertAssignments(tx, event, groupId, [userId]);
    if (!id) throw new Error("Missing group assignment");
    return id;
  });
}

async function insertAssignments(
  tx: PostgresJsTransaction<Schema>,
  event: RequestEvent,
  groupId: string,
  userIds: string[],
) {
  const assignments = await tx
    .insert(groupAssignment)
    .values(userIds.map((userId) => ({ id: crypto.randomUUID(), userId, groupId })))
    .returning();
  for (const assignment of assignments) {
    await auditFromEvent(
      event,
      "group_assignment.create",
      { targetType: "group_assignment", targetId: assignment.id, metadata: { assignment } },
      tx,
    );
  }
  return assignments.map((a) => a.id);
}

export const MAX_GROUP_ADDITIONS = 5000;

export const groupUserFields = {
  id: user.id,
  email: user.email,
  firstNames: user.firstNames,
  lastName: user.lastName,
  preferredName: user.preferredName,
};

/** Recompute the preview under the group lock. Never silently grant a different set of accounts. */
export async function bulkAssignGroup(
  db: Db,
  event: RequestEvent,
  {
    groupId,
    userIds,
    emails,
    confirm,
  }: {
    groupId: string;
    userIds: string[];
    emails: string;
    confirm?: string[];
  },
) {
  requireAdmin(event);
  return db.transaction(async (tx) => {
    await lockActiveGroup(tx, event, groupId);

    const addresses = emails
      .split(/[,;\r\n]/)
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);
    const byEmail = await getUsersByEmails(tx, addresses, new Date());
    const unmatched = addresses.filter((email) => !byEmail.has(email));
    const ids = [...userIds, ...addresses.flatMap((email) => byEmail.get(email)?.id ?? [])];
    const requests = Map.groupBy(ids, (id) => id);
    const accounts = await tx
      .select(groupUserFields)
      .from(user)
      .where(inArray(user.id, ids))
      .orderBy(user.email)
      .for("share");
    if (accounts.length !== requests.size) error(409, getLL(event.locals.locale).admin.groups.stale());
    const existing = await tx
      .select({ userId: groupAssignment.userId })
      .from(groupAssignment)
      .where(and(eq(groupAssignment.groupId, groupId), inArray(groupAssignment.userId, ids)));
    const assigned = new Set(existing.map((a) => a.userId));
    const duplicates = accounts.filter((a) => assigned.has(a.id) || (requests.get(a.id)?.length ?? 0) > 1);
    const matches = accounts.filter((a) => !assigned.has(a.id));
    if (matches.length > MAX_GROUP_ADDITIONS) {
      error(413, getLL(event.locals.locale).admin.groups.tooMany({ limit: MAX_GROUP_ADDITIONS }));
    }
    const current = matches.map((a) => a.id);
    if (confirm) {
      if (!current.length || current.length !== confirm.length || current.some((id, i) => id !== confirm[i])) {
        error(409, getLL(event.locals.locale).admin.groups.stale());
      }
      await insertAssignments(tx, event, groupId, current);
    }
    return { matches, duplicates, unmatched };
  });
}

export async function removeGroupMember(db: Db, event: RequestEvent, groupId: string, assignmentId: string) {
  requireAdmin(event);
  return db.transaction(async (tx) => {
    const target = and(eq(groupAssignment.groupId, groupId), eq(groupAssignment.id, assignmentId));
    const [assignment] = await tx.delete(groupAssignment).where(target).returning();
    if (!assignment) error(409, getLL(event.locals.locale).error.updateFailed());
    await auditFromEvent(
      event,
      "group_assignment.delete",
      {
        targetType: "group_assignment",
        targetId: assignment.id,
        metadata: { assignment },
      },
      tx,
    );
  });
}
