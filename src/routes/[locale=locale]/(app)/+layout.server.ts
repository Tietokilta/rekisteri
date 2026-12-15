import { redirect } from "@sveltejs/kit";
import type { LayoutServerLoad } from "./$types";
import { signInHref } from "#lib/server/auth/sign-in-next.js";
import { takeAccountSwitchNotice } from "#lib/server/auth/account-switch-notice.js";
import { db } from "#lib/server/db/index.js";
import { oidcClient } from "#lib/server/db/schema.js";
import { effectiveGroups } from "#lib/server/groups.js";
import { env } from "#lib/server/env.js";

export const load: LayoutServerLoad = async (event) => {
  if (!event.locals.user) {
    redirect(302, signInHref(event));
  }

  const [[existingClient], [group]] = await Promise.all([
    env.OIDC_ENABLED ? db.select({ id: oidcClient.clientId }).from(oidcClient).limit(1) : [],
    effectiveGroups(db, event.locals.user.id).limit(1),
  ]);

  return {
    user: event.locals.user,
    oidcEnabled: env.OIDC_ENABLED,
    hasGroups: Boolean(group),
    hasOidcClients: Boolean(existingClient),
    accountSwitch: takeAccountSwitchNotice(event, event.locals.user.id),
  };
};
