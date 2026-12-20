import { command, getRequestEvent, query } from "$app/server";
import { error } from "@sveltejs/kit";
import * as v from "valibot";
import { db } from "#lib/server/db/index.js";
import { userHasAdminAccess, userHasAdminWriteAccess } from "#lib/server/auth/admin.js";
import { and, eq, isNull, notInArray } from "drizzle-orm";
import { groupInclusion, user, userGroup } from "#lib/server/db/schema.js";
import {
  MAX_GROUP_ADDITIONS,
  bulkAssignGroup,
  createGroup,
  groupList,
  groupPaths,
  includeGroup,
  unlinkGroup,
  groupUserFields,
  roster,
  updateGroup,
} from "#lib/server/groups.js";

const id = v.pipe(v.string(), v.uuid());
const details = {
  displayName: v.pipe(v.string(), v.trim(), v.nonEmpty(), v.maxLength(150)),
  description: v.pipe(v.string(), v.trim(), v.maxLength(2000)),
};
const slug = v.pipe(v.string(), v.maxLength(100), v.regex(/^[a-z0-9]+([._-][a-z0-9]+)*$/));
export const create = command(v.object({ slug, ...details }), async (data) => {
  try {
    return await createGroup(db, getRequestEvent(), data);
  } catch (err) {
    if (
      err instanceof Error &&
      err.cause &&
      typeof err.cause === "object" &&
      "constraint_name" in err.cause &&
      err.cause.constraint_name === "user_group_slug_key"
    ) {
      return null;
    }
    throw err;
  }
});
export const edit = command(v.object({ id, ...details }), ({ id, ...data }) =>
  updateGroup(db, getRequestEvent(), id, data),
);
export const archive = command(v.object({ id, archived: v.boolean() }), ({ id, archived }) =>
  updateGroup(db, getRequestEvent(), id, { archived }),
);

export const groupMembers = query(id, async (groupId) => {
  const { locals } = getRequestEvent();
  if (!locals.session || !userHasAdminAccess(locals.user)) error(404, "Not found");
  const members = roster(db);
  return db
    .select({ ...groupUserFields, assignmentId: members.assignmentId, via: members.via })
    .from(members)
    .innerJoin(user, eq(members.userId, user.id))
    .where(eq(members.groupId, groupId))
    .orderBy(user.email);
});

export const directory = query(async () => {
  const { locals } = getRequestEvent();
  if (!locals.session || !userHasAdminWriteAccess(locals.user)) error(404, "Not found");
  return db.select(groupUserFields).from(user).orderBy(user.email);
});

export const choices = query(id, async (parent) => {
  const { locals } = getRequestEvent();
  if (!locals.session || !userHasAdminWriteAccess(locals.user)) error(404, "Not found");
  const paths = groupPaths(db);
  const ancestors = db.select({ id: paths.target }).from(paths).where(eq(paths.source, parent));
  const included = db
    .select({ id: groupInclusion.childGroupId })
    .from(groupInclusion)
    .where(eq(groupInclusion.parentGroupId, parent));
  return groupList(db).where(
    and(isNull(userGroup.archivedAt), notInArray(userGroup.id, ancestors), notInArray(userGroup.id, included)),
  );
});

export const include = command(v.object({ parent: id, child: id }), async ({ parent, child }) => {
  try {
    await includeGroup(db, getRequestEvent(), parent, child);
  } catch (err) {
    const cause = err instanceof Error && err.cause;
    if (
      cause &&
      typeof cause === "object" &&
      "constraint_name" in cause &&
      (cause.constraint_name === "group_inclusion_cycle" ||
        cause.constraint_name === "group_inclusion_parent_child_unique")
    ) {
      error(409, "Group relationship changed");
    }
    throw err;
  }
});
export const unlink = command(v.object({ parent: id, link: id }), ({ parent, link }) =>
  unlinkGroup(db, getRequestEvent(), parent, link),
);

const ids = v.pipe(v.array(v.string()), v.maxLength(MAX_GROUP_ADDITIONS));
const assignmentIds = v.pipe(v.array(id), v.maxLength(MAX_GROUP_ADDITIONS));
export const assign = command(
  v.strictObject({
    groupId: id,
    userIds: ids,
    emails: v.pipe(v.string(), v.maxLength(50_000)),
    removeAssignmentIds: v.optional(assignmentIds, []),
    includeInherited: v.optional(v.boolean()),
    confirm: v.optional(ids),
    confirmRemovals: v.optional(
      v.pipe(v.array(v.object({ assignmentId: id, via: v.array(id) })), v.maxLength(MAX_GROUP_ADDITIONS)),
    ),
  }),
  (input) => bulkAssignGroup(db, getRequestEvent(), input),
);
