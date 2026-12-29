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

async function lockGroup(
  tx: PostgresJsTransaction<Schema>,
  event: RequestEvent,
  groupId: string,
  requireActive: boolean,
) {
  const [group] = await tx
    .select({ id: userGroup.id, archivedAt: userGroup.archivedAt })
    .from(userGroup)
    .where(eq(userGroup.id, groupId))
    .for("update");
  if (!group || (requireActive && group.archivedAt)) error(404, getLL(event.locals.locale).error.resourceNotFound());
}

export async function assignGroup(
  db: Db,
  event: RequestEvent,
  { groupId, userId }: { groupId: string; userId: string },
) {
  requireAdmin(event);
  return db.transaction(async (tx) => {
    await lockGroup(tx, event, groupId, true);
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

async function deleteAssignments(
  tx: PostgresJsTransaction<Schema>,
  event: RequestEvent,
  groupId: string,
  assignmentIds: string[],
) {
  const deleted = await tx
    .delete(groupAssignment)
    .where(and(eq(groupAssignment.groupId, groupId), inArray(groupAssignment.id, assignmentIds)))
    .returning();
  if (deleted.length !== assignmentIds.length) error(409, getLL(event.locals.locale).admin.groups.stale());
  for (const assignment of deleted) {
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
  }
}

export const MAX_GROUP_ADDITIONS = 5000;

export const groupUserFields = {
  id: user.id,
  email: user.email,
  firstNames: user.firstNames,
  lastName: user.lastName,
  preferredName: user.preferredName,
};

function sameIds(a: string[], b: string[]) {
  return a.length === b.length && a.every((id, i) => id === b[i]);
}

/** Recompute the preview under the group lock. Never silently apply a different set of changes. */
export async function bulkAssignGroup(
  db: Db,
  event: RequestEvent,
  {
    groupId,
    userIds,
    emails,
    removeAssignmentIds = [],
    confirm,
    confirmRemovals,
  }: {
    groupId: string;
    userIds: string[];
    emails: string;
    removeAssignmentIds?: string[];
    confirm?: string[];
    confirmRemovals?: string[];
  },
) {
  requireAdmin(event);
  return db.transaction(async (tx) => {
    const addresses = emails
      .split(/[,;\r\n]/)
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);
    const hasAdditions = userIds.length > 0 || addresses.length > 0 || (confirm !== undefined && confirm.length > 0);
    await lockGroup(tx, event, groupId, hasAdditions || !removeAssignmentIds.length);

    const uniqueRemoveIds = [...new Set(removeAssignmentIds)];
    const removals = uniqueRemoveIds.length
      ? await tx
          .select({ ...groupUserFields, assignmentId: groupAssignment.id })
          .from(groupAssignment)
          .innerJoin(user, eq(groupAssignment.userId, user.id))
          .where(and(eq(groupAssignment.groupId, groupId), inArray(groupAssignment.id, uniqueRemoveIds)))
          .orderBy(user.email)
      : [];
    if (removals.length !== uniqueRemoveIds.length) error(409, getLL(event.locals.locale).admin.groups.stale());

    const byEmail = addresses.length ? await getUsersByEmails(tx, addresses, new Date()) : new Map();
    const unmatched = addresses.filter((email) => !byEmail.has(email));
    const ids = [...userIds, ...addresses.flatMap((email) => byEmail.get(email)?.id ?? [])];
    const requests = Map.groupBy(ids, (id) => id);
    const accounts = ids.length
      ? await tx.select(groupUserFields).from(user).where(inArray(user.id, ids)).orderBy(user.email).for("share")
      : [];
    if (accounts.length !== requests.size) error(409, getLL(event.locals.locale).admin.groups.stale());
    const existing = ids.length
      ? await tx
          .select({ userId: groupAssignment.userId })
          .from(groupAssignment)
          .where(and(eq(groupAssignment.groupId, groupId), inArray(groupAssignment.userId, ids)))
      : [];
    const assigned = new Set(existing.map((a) => a.userId));
    const duplicates = accounts.filter((a) => assigned.has(a.id) || (requests.get(a.id)?.length ?? 0) > 1);
    const matches = accounts.filter((a) => !assigned.has(a.id));
    if (matches.length > MAX_GROUP_ADDITIONS) {
      error(413, getLL(event.locals.locale).admin.groups.tooMany({ limit: MAX_GROUP_ADDITIONS }));
    }
    const currentAdditions = matches.map((a) => a.id);
    const currentRemovals = removals.map((r) => r.assignmentId);
    if (confirm !== undefined || confirmRemovals !== undefined) {
      const expectedAdditions = confirm ?? [];
      const expectedRemovals = confirmRemovals ?? [];
      if (
        (!currentAdditions.length && !currentRemovals.length) ||
        !sameIds(currentAdditions, expectedAdditions) ||
        !sameIds(currentRemovals, expectedRemovals)
      ) {
        error(409, getLL(event.locals.locale).admin.groups.stale());
      }
      if (currentRemovals.length) {
        await deleteAssignments(tx, event, groupId, currentRemovals);
      }
      if (currentAdditions.length) {
        await insertAssignments(tx, event, groupId, currentAdditions);
      }
    }
    return { matches, duplicates, unmatched, removals };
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
