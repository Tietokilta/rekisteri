import { BLOCKING_MEMBER_STATUSES } from "#lib/shared/enums.js";
import { redirect } from "@sveltejs/kit";
import type { PageServerLoad } from "./$types";
import { signInHref } from "#lib/server/auth/sign-in-next.js";
import { db } from "#lib/server/db/index.js";
import * as table from "#lib/server/db/schema.js";
import { eq, desc } from "drizzle-orm";
import { ensureUserHasQrToken } from "#lib/server/attendance/qr-token.js";
import { getPurchasableMemberships } from "#lib/server/membership/eligibility.js";
import { needsPersonalEmail } from "#lib/server/auth/secondary-email.js";
import { isPersonalEmailPromptDismissed } from "#lib/server/auth/personal-email-prompt.js";

export const load: PageServerLoad = async (event) => {
  if (!event.locals.user) {
    return redirect(302, signInHref(event));
  }

  const result = await db
    .select()
    .from(table.member)
    .innerJoin(table.membership, eq(table.member.membershipId, table.membership.id))
    .innerJoin(table.membershipType, eq(table.membership.membershipTypeId, table.membershipType.id))
    .where(eq(table.member.userId, event.locals.user.id))
    .orderBy(desc(table.membership.startTime));

  const memberships = result.map((m) => ({
    ...m.membership,
    membershipType: m.membership_type,
    status: m.member.status,
    unique_id: m.member.id,
  }));

  // Load QR token if user has active or past membership
  let qrToken: string | null = null;
  const hasValidMembership = memberships.some((m) => m.status === "active" || m.status === "resigned");

  if (hasValidMembership) {
    qrToken = await ensureUserHasQrToken(event.locals.user.id);
  }

  // Compute whether there are available memberships to purchase
  const hasAvailableMemberships = (await getPurchasableMemberships(db, event.locals.user.id)).length > 0;

  const existingId = event.cookies.get("join_existing");
  if (existingId) event.cookies.delete("join_existing", { path: "/" });

  return {
    existing: memberships.find((m) => m.unique_id === existingId && BLOCKING_MEMBER_STATUSES.has(m.status)),
    user: event.locals.user,
    memberships,
    qrToken,
    hasAvailableMemberships,
    needsPersonalEmail:
      !isPersonalEmailPromptDismissed(event, event.locals.user.id) && (await needsPersonalEmail(event.locals.user)),
  };
};
