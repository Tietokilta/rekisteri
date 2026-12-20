import { error } from "@sveltejs/kit";
import { isNull, or, sql } from "drizzle-orm";
import { oidcClient } from "#lib/server/db/schema.js";
import type { PageServerLoad } from "./$types";
import { userHasAdminAccess } from "#lib/server/auth/admin.js";
import { db } from "#lib/server/db/index.js";
import { env } from "#lib/server/env.js";
import { groupList, groupPaths } from "#lib/server/groups.js";

export const load: PageServerLoad = async ({ locals }) => {
  if (!locals.session || !userHasAdminAccess(locals.user)) error(404, "Not found");
  const paths = groupPaths(db);
  const [rows, signInClients] = await Promise.all([
    groupList(db),
    env.OIDC_ENABLED
      ? db
          .selectDistinct({ groupId: paths.source, name: oidcClient.name })
          .from(paths)
          .innerJoin(oidcClient, sql`${paths.target} = any(${oidcClient.requiredGroupIds})`)
          .where(or(paths.active, isNull(paths.via)))
          .orderBy(oidcClient.name)
      : Promise.resolve([]),
  ]);
  const groups = rows.map((group) => ({
    ...group,
    signInApps: signInClients.filter((client) => client.groupId === group.id).map((c) => c.name),
  }));
  return { groups };
};
