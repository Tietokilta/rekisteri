import { error } from "@sveltejs/kit";
import { isNull, or, sql } from "drizzle-orm";
import { groupInclusion, oidcClient } from "#lib/server/db/schema.js";
import type { PageServerLoad } from "./$types";
import { userHasAdminAccess } from "#lib/server/auth/admin.js";
import { db } from "#lib/server/db/index.js";
import { env } from "#lib/server/env.js";
import { groupList, groupPaths } from "#lib/server/groups.js";

export const load: PageServerLoad = async ({ locals }) => {
  if (!locals.session || !userHasAdminAccess(locals.user)) error(404, "Not found");
  const paths = groupPaths(db);
  const [rows, links, signInClients] = await Promise.all([
    groupList(db),
    db.select().from(groupInclusion),
    env.OIDC_ENABLED
      ? db
          .selectDistinct({ groupId: paths.source, name: oidcClient.name })
          .from(paths)
          .innerJoin(oidcClient, sql`${paths.target} = any(${oidcClient.requiredGroupIds})`)
          .where(or(paths.active, isNull(paths.via)))
          .orderBy(oidcClient.name)
      : Promise.resolve([]),
  ]);
  const byId = new Map(
    rows.map(({ id, displayName, slug, archivedAt }) => [id, { id, name: displayName, slug, archivedAt }]),
  );
  const groups = rows.map((group) => ({
    parents: links.flatMap((link) => {
      const parent = link.childGroupId === group.id && byId.get(link.parentGroupId);
      return parent ? [parent] : [];
    }),
    children: links.flatMap((link) => {
      const child = link.parentGroupId === group.id && byId.get(link.childGroupId);
      return child ? [{ ...child, link: link.id }] : [];
    }),
    ...group,
    signInApps: signInClients.filter((client) => client.groupId === group.id).map((c) => c.name),
  }));
  return { groups };
};
