import { redirect } from "@sveltejs/kit";
import type { PageServerLoad } from "./$types";
import { signInHref } from "#lib/server/auth/sign-in-next.js";
import { countOtherSessions } from "#lib/server/auth/session.js";

export const load: PageServerLoad = async (event) => {
  if (!event.locals.user || !event.locals.session) {
    redirect(302, signInHref(event));
  }

  return {
    user: event.locals.user,
    otherSessions: await countOtherSessions(event.locals.user.id, event.locals.session.id),
  };
};
