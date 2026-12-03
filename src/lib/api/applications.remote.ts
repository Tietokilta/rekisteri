import { form, getRequestEvent } from "$app/server";
import { error } from "@sveltejs/kit";
import { db } from "#lib/server/db/index.js";
import { env } from "#lib/server/env.js";
import { getLL } from "#lib/server/i18n.js";
import { auditFromEvent } from "#lib/server/audit.js";
import { revokeClientAccess } from "#lib/server/oidc/revoke.js";
import { revokeGrantSchema } from "./applications.schema";

export const revokeGrant = form(revokeGrantSchema, async (data) => {
  const event = getRequestEvent();
  const LL = getLL(event.locals.locale);

  if (!env.OIDC_ENABLED) error(404, "Not found");
  if (!event.locals.session || !event.locals.user) {
    error(401, "Unauthorized");
  }

  const clientId = data.clientId;
  await revokeClientAccess(db, event.locals.user.id, clientId);

  await auditFromEvent(event, "oidc_consent.revoke", {
    targetType: "oidc_client",
    targetId: clientId,
  });

  return { success: true, message: LL.settings.applications.revokedSuccess() };
});
