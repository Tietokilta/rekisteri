import { error } from "@sveltejs/kit";
import type { PageServerLoad } from "./$types";
import { userHasAdminAccess } from "#lib/server/auth/admin.js";
import { db } from "#lib/server/db/index.js";
import { oidcClient, userGroup } from "#lib/server/db/schema.js";
import { asc } from "drizzle-orm";
import { env } from "#lib/server/env.js";

export const load: PageServerLoad = async (event) => {
  if (!env.OIDC_ENABLED || !event.locals.session || !userHasAdminAccess(event.locals.user)) {
    return error(404, "Not found");
  }

  // Everything but the client secret hash, which the page never needs
  const oidcClients = await db
    .select({
      clientId: oidcClient.clientId,
      name: oidcClient.name,
      type: oidcClient.type,
      redirectUris: oidcClient.redirectUris,
      scopes: oidcClient.scopes,
      updatedAt: oidcClient.updatedAt,
      requiredGroupIds: oidcClient.requiredGroupIds,
      sharedGroupIds: oidcClient.sharedGroupIds,
      requireActiveMembership: oidcClient.requireActiveMembership,
    })
    .from(oidcClient)
    .orderBy(asc(oidcClient.name));

  const groups = await db
    .select({
      id: userGroup.id,
      displayName: userGroup.displayName,
      slug: userGroup.slug,
      archivedAt: userGroup.archivedAt,
    })
    .from(userGroup)
    .orderBy(userGroup.displayName, userGroup.slug);
  return { oidcClients, groups };
};
