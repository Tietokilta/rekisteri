import { error } from "@sveltejs/kit";
import { command, getRequestEvent, query } from "$app/server";
import { db } from "#lib/server/db/index.js";
import * as table from "#lib/server/db/schema.js";
import { getLL } from "#lib/server/i18n.js";
import { userHasAdminWriteAccess } from "#lib/server/auth/admin.js";
import { getMembershipHistory } from "#lib/server/membership/history.js";
import { canonicalUserPair, findMergeSuggestions } from "#lib/server/merge-suggestions.js";
import { dismissMergeSuggestionSchema } from "./schema";

function requireAdminWriter() {
  const event = getRequestEvent();
  if (!event.locals.session || !event.locals.user || !userHasAdminWriteAccess(event.locals.user)) {
    error(404, getLL(event.locals.locale).error.resourceNotFound());
  }
  return event.locals.user;
}

/** Likely duplicate accounts, with each account's memberships for the year strip. Admin-only. */
export const mergeSuggestions = query(async () => {
  requireAdminWriter();
  const suggestions = await findMergeSuggestions(db);
  const history = await getMembershipHistory(db, [
    ...new Set(suggestions.flatMap((s) => [s.primaryUserId, s.secondaryUserId])),
  ]);
  return { suggestions, history: Object.fromEntries(history) };
});

/** Marks a suggested pair as "not the same person", so it isn't suggested again. */
export const dismissMergeSuggestion = command(dismissMergeSuggestionSchema, async (pair) => {
  const admin = requireAdminWriter();
  const [userAId, userBId] = canonicalUserPair(pair.userAId, pair.userBId);
  await db.insert(table.userMergeDismissal).values({ userAId, userBId, dismissedBy: admin.id }).onConflictDoNothing();
  await mergeSuggestions().refresh();
});
