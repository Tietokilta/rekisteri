import { error, type RequestEvent } from "@sveltejs/kit";
import { and, eq, gte, inArray, isNull, lte, or } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { auditFromEvent } from "#lib/server/audit.js";
import { userHasAdminWriteAccess } from "#lib/server/auth/admin.js";
import type { Schema } from "#lib/server/db/index.js";
import { groupAssignment, userGroup } from "#lib/server/db/schema.js";
import { getLL } from "#lib/server/i18n.js";

type Db = PostgresJsDatabase<Schema>;
type GroupDetails = { displayName: string; description?: string | null };
type Term = { startDate?: string | null; endDate?: string | null };

const helsinkiDay = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Helsinki" });

export function effectiveGroups(db: Db, userId: string, now = new Date()) {
  const day = helsinkiDay.format(now);
  return db
    .selectDistinct({ id: userGroup.id, slug: userGroup.slug })
    .from(groupAssignment)
    .innerJoin(userGroup, eq(groupAssignment.groupId, userGroup.id))
    .where(
      and(
        eq(groupAssignment.userId, userId),
        isNull(userGroup.archivedAt),
        or(isNull(groupAssignment.startDate), lte(groupAssignment.startDate, day)),
        or(isNull(groupAssignment.endDate), gte(groupAssignment.endDate, day)),
      ),
    )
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
  { groupId, userId, startDate, endDate }: Term & { groupId: string; userId: string },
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
    const [assignment] = await tx
      .insert(groupAssignment)
      .values({ id, userId, groupId, startDate, endDate })
      .returning();
    await auditFromEvent(
      event,
      "group_assignment.create",
      { targetType: "group_assignment", targetId: id, metadata: { assignment } },
      tx,
    );
    return id;
  });
}

/** Set an inclusive end date to end a term. Omitted boundaries stay unchanged, null clears one. */
export async function updateGroupAssignment(db: Db, event: RequestEvent, id: string, { startDate, endDate }: Term) {
  requireAdmin(event);
  return db.transaction(async (tx) => {
    const [before] = await tx.select().from(groupAssignment).where(eq(groupAssignment.id, id)).for("update");
    if (!before) error(404, getLL(event.locals.locale).error.resourceNotFound());
    const [after] = await tx
      .update(groupAssignment)
      .set({ startDate, endDate })
      .where(eq(groupAssignment.id, id))
      .returning();
    await auditFromEvent(
      event,
      "group_assignment.update",
      { targetType: "group_assignment", targetId: id, metadata: { before, after } },
      tx,
    );
  });
}
