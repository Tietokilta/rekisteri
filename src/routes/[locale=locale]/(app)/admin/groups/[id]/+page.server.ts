import { error } from "@sveltejs/kit";
import { eq, arrayContains } from "drizzle-orm";
import type { PageServerLoad } from "./$types";
import { userHasAdminAccess } from "#lib/server/auth/admin.js";
import { db } from "#lib/server/db/index.js";
import { env } from "#lib/server/env.js";
import { groupAssignment, user, oidcClient } from "#lib/server/db/schema.js";
import { groupUserFields } from "#lib/server/groups.js";

export const load: PageServerLoad = async ({ locals, params }) => {
  if (!locals.session || !userHasAdminAccess(locals.user)) error(404, "Not found");
  const group = await db.query.userGroup.findFirst({ where: { id: params.id } });
  if (!group) error(404, "Not found");
  const members = await db
    .select({ ...groupUserFields, assignmentId: groupAssignment.id })
    .from(groupAssignment)
    .innerJoin(user, eq(groupAssignment.userId, user.id))
    .where(eq(groupAssignment.groupId, group.id))
    .orderBy(user.email);
  const signInApps = env.OIDC_ENABLED
    ? await db
        .select({ name: oidcClient.name })
        .from(oidcClient)
        .where(arrayContains(oidcClient.requiredGroupIds, [group.id]))
        .orderBy(oidcClient.name)
    : [];
  return { group, members, signInApps: signInApps.map((app) => app.name) };
};
