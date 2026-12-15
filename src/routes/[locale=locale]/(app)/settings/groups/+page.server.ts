import { redirect } from "@sveltejs/kit";
import type { PageServerLoad } from "./$types";
import { signInHref } from "#lib/server/auth/sign-in-next.js";
import { db } from "#lib/server/db/index.js";
import { effectiveGroups } from "#lib/server/groups.js";

export const load: PageServerLoad = async (event) => {
  const { user, session } = event.locals;
  if (!user || !session) redirect(302, signInHref(event));
  return { groups: await effectiveGroups(db, user.id) };
};
