import { error } from "@sveltejs/kit";
import type { PageServerLoad } from "./$types";
import { userHasAdminAccess } from "#lib/server/auth/admin.js";
import { db } from "#lib/server/db/index.js";

export const load: PageServerLoad = async ({ locals }) => {
  if (!locals.session || !userHasAdminAccess(locals.user)) error(404, "Not found");
  return { groups: await db.query.userGroup.findMany({ orderBy: { displayName: "asc", slug: "asc" } }) };
};
