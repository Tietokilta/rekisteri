import { error } from "@sveltejs/kit";
import { count, eq, getColumns } from "drizzle-orm";
import { groupAssignment, userGroup } from "#lib/server/db/schema.js";
import type { PageServerLoad } from "./$types";
import { userHasAdminAccess } from "#lib/server/auth/admin.js";
import { db } from "#lib/server/db/index.js";

export const load: PageServerLoad = async ({ locals }) => {
  if (!locals.session || !userHasAdminAccess(locals.user)) error(404, "Not found");
  const groups = await db
    .select({ ...getColumns(userGroup), memberCount: count(groupAssignment.id) })
    .from(userGroup)
    .leftJoin(groupAssignment, eq(groupAssignment.groupId, userGroup.id))
    .groupBy(userGroup.id)
    .orderBy(userGroup.displayName, userGroup.slug);
  return { groups };
};
