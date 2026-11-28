import { redirect } from "@sveltejs/kit";
import type { PageServerLoad } from "./$types";
import { route } from "#lib/ROUTES.js";

// Moved to a section of the account page; links in sent emails still point here
export const load: PageServerLoad = ({ params, url }) => {
  redirect(301, `${route("/[locale=locale]/settings/account", { locale: params.locale })}${url.search}#applications`);
};
