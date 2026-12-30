import { error, type RequestEvent } from "@sveltejs/kit";
import { and, count, countDistinct, eq, getColumns, inArray, isNull, or, sql } from "drizzle-orm";
import type { PostgresJsDatabase, PostgresJsTransaction } from "drizzle-orm/postgres-js";
import { getUsersByEmails } from "#lib/server/auth/secondary-email.js";
import { auditFromEvent } from "#lib/server/audit.js";
import { userHasAdminWriteAccess } from "#lib/server/auth/admin.js";
import type { Schema } from "#lib/server/db/index.js";
import { groupAssignment, groupInclusion, user, userGroup } from "#lib/server/db/schema.js";
import { getLL } from "#lib/server/i18n.js";

type Db = PostgresJsDatabase<Schema>;
type GroupDetails = { displayName: string; description?: string | null };

// Walk groups, not users. UNION collapses converging paths while keeping the
// immediate child for attribution. Inactive paths matter for consent and cycles.
export function groupPaths(db: Db) {
  return db
    .select({
      source: sql<string>`p.source`.as("source"),
      target: sql<string>`p.target`.as("target"),
      via: sql<string | null>`p.via`.as("via"),
      active: sql<boolean>`p.active`.as("active"),
    })
    .from(sql`(
    with recursive paths(source, target, via, active) as (
      select id, id, null::text, archived_at is null from user_group
      union
      select p.source, g.id, p.target, p.active and g.archived_at is null
      from paths p
      join group_inclusion i on i.child_group_id = p.target
      join user_group g on g.id = i.parent_group_id
    )
    select * from paths
  ) p`)
    .as("paths");
}

export function membershipSources(db: Db) {
  const paths = groupPaths(db);
  return db
    .select({
      userId: groupAssignment.userId,
      assignmentId: groupAssignment.id,
      groupId: paths.target,
      via: paths.via,
      active: paths.active,
    })
    .from(groupAssignment)
    .innerJoin(paths, eq(paths.source, groupAssignment.groupId))
    .as("sources");
}

export function effectiveGroups(db: Db, userId: string) {
  const sources = membershipSources(db);
  return db
    .selectDistinct({ id: userGroup.id, slug: userGroup.slug, displayName: userGroup.displayName })
    .from(sources)
    .innerJoin(userGroup, eq(sources.groupId, userGroup.id))
    .where(and(eq(sources.userId, userId), sources.active))
    .orderBy(userGroup.slug);
}

// Archived groups retain their direct rows so admins can still remove assignments.
export function groupList(db: Db) {
  const sources = membershipSources(db);
  return db
    .select({ ...getColumns(userGroup), memberCount: countDistinct(sources.userId) })
    .from(userGroup)
    .leftJoin(sources, and(eq(sources.groupId, userGroup.id), or(sources.active, isNull(sources.via))))
    .groupBy(userGroup.id)
    .orderBy(userGroup.displayName, userGroup.slug);
}

export function roster(db: Db) {
  const sources = membershipSources(db);
  return db
    .select({
      userId: sources.userId,
      groupId: sources.groupId,
      assignmentId: sql<string | null>`max(${sources.assignmentId}) filter (where ${sources.via} is null)`.as(
        "assignment_id",
      ),
      via: sql<
        { id: string; name: string }[]
      >`coalesce(jsonb_agg(distinct jsonb_build_object('id', ${userGroup.id}, 'name', ${userGroup.displayName}))
      filter (where ${sources.via} is not null), '[]'::jsonb)`.as("inherited"),
    })
    .from(sources)
    .leftJoin(userGroup, eq(sources.via, userGroup.id))
    .where(or(sources.active, isNull(sources.via)))
    .groupBy(sources.userId, sources.groupId)
    .as("roster");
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

async function lockGroups(
  tx: PostgresJsTransaction<Schema>,
  event: RequestEvent,
  requireActive: boolean,
  ...ids: string[]
) {
  const groups = await tx
    .select({ id: userGroup.id })
    .from(userGroup)
    .where(and(inArray(userGroup.id, ids), requireActive ? isNull(userGroup.archivedAt) : undefined))
    .orderBy(userGroup.id)
    .for("update");
  if (groups.length !== ids.length) error(404, getLL(event.locals.locale).error.resourceNotFound());
}

// Count people whose only active route into the parent is this child.
async function affectedMembers(tx: PostgresJsTransaction<Schema>, parent: string, child: string) {
  const sources = membershipSources(tx);
  const affected = tx
    .select({ id: sources.userId })
    .from(sources)
    .where(and(eq(sources.groupId, parent), sources.active))
    .groupBy(sources.userId)
    .having(sql`bool_and(${sources.via} is not distinct from ${child})`)
    .as("affected");
  const [row] = await tx.select({ total: count() }).from(affected);
  return row?.total ?? 0;
}

export async function includeGroup(db: Db, event: RequestEvent, parentGroupId: string, childGroupId: string) {
  requireAdmin(event);
  return db.transaction(async (tx) => {
    // The cycle check needs a fresh snapshot after waiting for another writer.
    await tx.setTransaction({ isolationLevel: "read committed" });
    await lockGroups(tx, event, true, parentGroupId, childGroupId);
    const id = crypto.randomUUID();
    await tx.insert(groupInclusion).values({ id, parentGroupId, childGroupId });
    const affected = await affectedMembers(tx, parentGroupId, childGroupId);
    await auditFromEvent(
      event,
      "group_inclusion.create",
      {
        targetType: "group_inclusion",
        targetId: id,
        metadata: { parentGroupId, childGroupId, affected },
      },
      tx,
    );
    return id;
  });
}

export async function unlinkGroup(db: Db, event: RequestEvent, parentGroupId: string, id: string) {
  requireAdmin(event);
  return db.transaction(async (tx) => {
    // Count remaining paths in a fresh snapshot after acquiring the parent lock.
    await tx.setTransaction({ isolationLevel: "read committed" });
    await lockGroups(tx, event, false, parentGroupId);
    const [link] = await tx
      .select()
      .from(groupInclusion)
      .where(and(eq(groupInclusion.id, id), eq(groupInclusion.parentGroupId, parentGroupId)))
      .for("update");
    if (!link) error(409, getLL(event.locals.locale).error.updateFailed());
    const affected = await affectedMembers(tx, parentGroupId, link.childGroupId);
    await tx.delete(groupInclusion).where(eq(groupInclusion.id, id));
    await auditFromEvent(
      event,
      "group_inclusion.delete",
      {
        targetType: "group_inclusion",
        targetId: id,
        metadata: { parentGroupId, childGroupId: link.childGroupId, affected },
      },
      tx,
    );
  });
}

export async function assignGroup(
  db: Db,
  event: RequestEvent,
  { groupId, userId }: { groupId: string; userId: string },
) {
  requireAdmin(event);
  return db.transaction(async (tx) => {
    await lockGroups(tx, event, true, groupId);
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
    includeInherited,
    confirm,
    confirmRemovals,
  }: {
    groupId: string;
    userIds: string[];
    emails: string;
    removeAssignmentIds?: string[];
    includeInherited?: boolean;
    confirm?: string[];
    confirmRemovals?: { assignmentId: string; via: string[] }[];
  },
) {
  requireAdmin(event);
  return db.transaction(async (tx) => {
    const addresses = emails
      .split(/[,;\r\n]/)
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);
    const hasAdditions = userIds.length > 0 || addresses.length > 0 || (confirm !== undefined && confirm.length > 0);
    await lockGroups(tx, event, hasAdditions || !removeAssignmentIds.length, groupId);

    const members = roster(tx);
    const uniqueRemoveIds = [...new Set(removeAssignmentIds)];
    const removals = uniqueRemoveIds.length
      ? await tx
          .select({ ...groupUserFields, assignmentId: sql<string>`${members.assignmentId}`, via: members.via })
          .from(members)
          .innerJoin(user, eq(members.userId, user.id))
          .where(and(eq(members.groupId, groupId), inArray(members.assignmentId, uniqueRemoveIds)))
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
          .select({ userId: members.userId, assignmentId: members.assignmentId })
          .from(members)
          .where(and(eq(members.groupId, groupId), inArray(members.userId, ids)))
      : [];
    const assigned = new Map(existing.map((a) => [a.userId, a.assignmentId]));
    const duplicates = accounts.filter((a) => assigned.get(a.id) || (requests.get(a.id)?.length ?? 0) > 1);
    const inherited = accounts.filter((a) => assigned.get(a.id) === null);
    const matches = accounts.filter((a) => !assigned.has(a.id));
    const currentAdditions = (includeInherited ? [...matches, ...inherited] : matches).map((a) => a.id);
    if (currentAdditions.length > MAX_GROUP_ADDITIONS) {
      error(413, getLL(event.locals.locale).admin.groups.tooMany({ limit: MAX_GROUP_ADDITIONS }));
    }
    const currentRemovals = removals.map((r) => r.assignmentId);
    if (confirm !== undefined || confirmRemovals !== undefined) {
      const expectedAdditions = confirm ?? [];
      const expectedRemovals = confirmRemovals ?? [];
      if (
        (!currentAdditions.length && !currentRemovals.length) ||
        !sameIds(currentAdditions, expectedAdditions) ||
        removals.length !== expectedRemovals.length ||
        removals.some((r, i) => {
          const expected = expectedRemovals[i];
          return (
            r.assignmentId !== expected?.assignmentId ||
            !sameIds(r.via.map((g) => g.id).toSorted(), expected.via.toSorted())
          );
        })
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
    return { matches, inherited, duplicates, unmatched, removals };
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
