import { redirect } from "@sveltejs/kit";
import type { PageServerLoad } from "./$types";
import { signInHref } from "#lib/server/auth/sign-in-next.js";
import { db } from "#lib/server/db/index.js";
import { and, eq, isNull } from "drizzle-orm";
import { userGroup } from "#lib/server/db/schema.js";
import { roster } from "#lib/server/groups.js";

export const load: PageServerLoad = async (event) => {
  const { user, session } = event.locals;
  if (!user || !session) redirect(302, signInHref(event));
  const rows = roster(db);
  const groups = await db
    .select({
      id: userGroup.id,
      displayName: userGroup.displayName,
      slug: userGroup.slug,
      via: rows.via,
      direct: rows.assignmentId,
    })
    .from(rows)
    .innerJoin(userGroup, eq(rows.groupId, userGroup.id))
    .where(and(eq(rows.userId, user.id), isNull(userGroup.archivedAt)))
    .orderBy(userGroup.slug);
  return {
    groups: groups.map(({ via, direct, ...group }) => ({ ...group, direct: !!direct, via: via.map((g) => g.name) })),
  };
};
