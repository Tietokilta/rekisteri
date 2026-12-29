import { error } from "@sveltejs/kit";
import { count, eq, getColumns, isNotNull } from "drizzle-orm";
import { groupAssignment, oidcClient, userGroup } from "#lib/server/db/schema.js";
import type { PageServerLoad } from "./$types";
import { userHasAdminAccess } from "#lib/server/auth/admin.js";
import { db } from "#lib/server/db/index.js";
import { env } from "#lib/server/env.js";

export const load: PageServerLoad = async ({ locals }) => {
  if (!locals.session || !userHasAdminAccess(locals.user)) error(404, "Not found");
  const [rows, signInClients] = await Promise.all([
    db
      .select({ ...getColumns(userGroup), memberCount: count(groupAssignment.id) })
      .from(userGroup)
      .leftJoin(groupAssignment, eq(groupAssignment.groupId, userGroup.id))
      .groupBy(userGroup.id)
      .orderBy(userGroup.displayName, userGroup.slug),
    env.OIDC_ENABLED
      ? db
          .select({ name: oidcClient.name, requiredGroupIds: oidcClient.requiredGroupIds })
          .from(oidcClient)
          .where(isNotNull(oidcClient.requiredGroupIds))
          .orderBy(oidcClient.name)
      : Promise.resolve([]),
  ]);
  const groups = rows.map((group) => ({
    ...group,
    signInApps: signInClients.filter((client) => client.requiredGroupIds?.includes(group.id)).map((c) => c.name),
  }));
  return { groups };
};
