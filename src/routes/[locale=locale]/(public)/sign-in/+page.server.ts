import { redirect } from "@sveltejs/kit";
import type { PageServerLoad } from "./$types";
import { emailCookieName } from "#lib/server/auth/email.js";
import { consumeSignInNext, setSignInNextCookie } from "#lib/server/auth/sign-in-next.js";
import { route } from "#lib/ROUTES.js";
import { resolveNext } from "#lib/utils/next.js";
import { db } from "#lib/server/db/index.js";
import { getPurchasableMemberships } from "#lib/server/membership/eligibility.js";

export const load: PageServerLoad = async (event) => {
  setSignInNextCookie(event, event.url.searchParams.get("next"));

  if (event.locals.user) {
    redirect(302, consumeSignInNext(event));
  }

  // If email cookie exists, redirect to OTP verification page
  const emailCookie = event.cookies.get(emailCookieName);
  if (emailCookie) {
    redirect(302, route("/[locale=locale]/sign-in/email", { locale: event.locals.locale }));
  }

  const locale = event.locals.locale;
  const next = resolveNext(event.url.searchParams.get("next"), locale);
  const destination = next && new URL(next, event.url.origin);
  if (destination && destination.pathname === route("/[locale=locale]/new", { locale })) {
    const id = destination.searchParams.get("membership");
    if (id) {
      const selected = (await getPurchasableMemberships(db, null)).find((m) => m.id === id);
      if (selected) {
        return {
          selection: { name: selected.membershipType.name[locale], student: selected.requiresStudentVerification },
        };
      }
    }
  }
  return { browse: !next || next === route("/[locale=locale]", { locale }) };
};
