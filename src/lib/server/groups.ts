import { error, type RequestEvent } from "@sveltejs/kit";
import { and, eq, inArray, isNull } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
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

export async function assignGroup(
  db: Db,
  event: RequestEvent,
  { groupId, userId }: { groupId: string; userId: string },
) {
  requireAdmin(event);
  return db.transaction(async (tx) => {
    const [group] = await tx
      .select({ id: userGroup.id })
      .from(userGroup)
      .where(and(eq(userGroup.id, groupId), isNull(userGroup.archivedAt)))
      .for("share");
    if (!group) error(404, getLL(event.locals.locale).error.resourceNotFound());
    const id = crypto.randomUUID();
    const [assignment] = await tx.insert(groupAssignment).values({ id, userId, groupId }).returning();
    await auditFromEvent(
      event,
      "group_assignment.create",
      { targetType: "group_assignment", targetId: id, metadata: { assignment } },
      tx,
    );
    return id;
  });
}

export const groupUserFields = {
  id: user.id,
  email: user.email,
  firstNames: user.firstNames,
  lastName: user.lastName,
  preferredName: user.preferredName,
};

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
