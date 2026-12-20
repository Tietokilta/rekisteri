import { command, getRequestEvent, query } from "$app/server";
import { error } from "@sveltejs/kit";
import * as v from "valibot";
import { db } from "#lib/server/db/index.js";
import { user } from "#lib/server/db/schema.js";
import { userHasAdminWriteAccess } from "#lib/server/auth/admin.js";
import {
  MAX_GROUP_ADDITIONS,
  bulkAssignGroup,
  createGroup,
  groupUserFields,
  updateGroup,
  removeGroupMember,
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
export const removeMember = command(v.object({ groupId: id, assignmentId: id }), ({ groupId, assignmentId }) =>
  removeGroupMember(db, getRequestEvent(), groupId, assignmentId),
);

export const directory = query(async () => {
  const { locals } = getRequestEvent();
  if (!locals.session || !userHasAdminWriteAccess(locals.user)) error(404, "Not found");
  return db.select(groupUserFields).from(user).orderBy(user.email);
});

const ids = v.pipe(v.array(v.string()), v.maxLength(MAX_GROUP_ADDITIONS));
export const assign = command(
  v.strictObject({
    groupId: id,
    userIds: ids,
    emails: v.pipe(v.string(), v.maxLength(50_000)),
    includeInherited: v.optional(v.boolean()),
    confirm: v.optional(ids),
  }),
  (input) => bulkAssignGroup(db, getRequestEvent(), input),
);
