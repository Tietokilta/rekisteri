import { error } from "@sveltejs/kit";
import { and, eq, exists, isNull, or, sql } from "drizzle-orm";
import type { PageServerLoad } from "./$types";
import { userHasAdminAccess } from "#lib/server/auth/admin.js";
import { db } from "#lib/server/db/index.js";
import { env } from "#lib/server/env.js";
import { groupInclusion, user, userGroup, oidcClient } from "#lib/server/db/schema.js";
import { groupPaths, groupUserFields, roster } from "#lib/server/groups.js";

export const load: PageServerLoad = async ({ locals, params }) => {
  if (!locals.session || !userHasAdminAccess(locals.user)) error(404, "Not found");
  const group = await db.query.userGroup.findFirst({ where: { id: params.id } });
  if (!group) error(404, "Not found");
  const rows = roster(db);
  const members = await db
    .select({ ...groupUserFields, assignmentId: rows.assignmentId, via: rows.via })
    .from(rows)
    .innerJoin(user, eq(rows.userId, user.id))
    .where(eq(rows.groupId, group.id))
    .orderBy(user.lastName, user.firstNames, user.email);
  const paths = groupPaths(db);
  const signInApps = env.OIDC_ENABLED
    ? await db
        .select({ name: oidcClient.name })
        .from(oidcClient)
        .where(
          exists(
            db
              .select({ id: paths.target })
              .from(paths)
              .where(
                and(
                  eq(paths.source, group.id),
                  or(paths.active, isNull(paths.via)),
                  sql`${paths.target} = any(${oidcClient.requiredGroupIds})`,
                ),
              ),
          ),
        )
        .orderBy(oidcClient.name)
    : [];
  const links = await db
    .select({
      link: groupInclusion.id,
      parent: groupInclusion.parentGroupId,
      id: userGroup.id,
      name: userGroup.displayName,
      slug: userGroup.slug,
      archivedAt: userGroup.archivedAt,
    })
    .from(groupInclusion)
    .innerJoin(
      userGroup,
      or(
        and(eq(groupInclusion.parentGroupId, group.id), eq(groupInclusion.childGroupId, userGroup.id)),
        and(eq(groupInclusion.childGroupId, group.id), eq(groupInclusion.parentGroupId, userGroup.id)),
      ),
    )
    .orderBy(userGroup.displayName, userGroup.slug);
  return {
    group,
    members,
    signInApps: signInApps.map((app) => app.name),
    parents: links.filter((l) => l.parent !== group.id),
    children: links.filter((l) => l.parent === group.id),
  };
};
