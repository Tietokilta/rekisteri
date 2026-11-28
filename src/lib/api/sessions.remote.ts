import { error } from "@sveltejs/kit";
import { form, getRequestEvent } from "$app/server";
import { invalidateOtherSessions } from "#lib/server/auth/session.js";
import { auditFromEvent } from "#lib/server/audit.js";
import { getLL } from "#lib/server/i18n.js";

/**
 * End every session of the account except this one, e.g. after losing a phone or
 * noticing an address you don't recognize. Apps keep their own tokens; those are
 * revoked on the applications page.
 */
export const signOutOtherDevices = form(async () => {
  const event = getRequestEvent();
  const LL = getLL(event.locals.locale);
  if (!event.locals.user || !event.locals.session) {
    error(401, LL.error.notAuthenticated());
  }

  const sessions = await invalidateOtherSessions(event.locals.user.id, event.locals.session.id);
  await auditFromEvent(event, "auth.sign_out_other_devices", {
    targetType: "user",
    targetId: event.locals.user.id,
    metadata: { reason: "requested", sessions },
  });

  return { sessions };
});
