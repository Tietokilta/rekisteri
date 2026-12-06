import { redirect } from "@sveltejs/kit";
import type { PageServerLoad } from "./$types";
import { signInHref } from "#lib/server/auth/sign-in-next.js";
import { db } from "#lib/server/db/index.js";
import * as table from "#lib/server/db/schema.js";
import { eq, desc } from "drizzle-orm";
import { getUserSecondaryEmails, needsPersonalEmail, pickStudentEmail } from "#lib/server/auth/secondary-email.js";
import { isPersonalEmailPromptDismissed } from "#lib/server/auth/personal-email-prompt.js";
import { getPurchasableMemberships } from "#lib/server/membership/eligibility.js";
import { checkAutoApprovalEligibility } from "#lib/server/payment/auto-approval.js";

export const load: PageServerLoad = async (event) => {
  if (!event.locals.user) {
    return redirect(302, signInHref(event));
  }

  const user = event.locals.user;

  const result = await db
    .select()
    .from(table.member)
    .innerJoin(table.membership, eq(table.member.membershipId, table.membership.id))
    .innerJoin(table.membershipType, eq(table.membership.membershipTypeId, table.membershipType.id))
    .where(eq(table.member.userId, user.id))
    .orderBy(desc(table.membership.startTime));

  const memberships = result.map((m) => ({
    ...m.membership,
    membershipType: m.membership_type,
    status: m.member.status,
  }));

  // Only show purchasable memberships (non-expired, non-overlapping, with Stripe price)
  const availableMembershipsRaw = await getPurchasableMemberships(db, user.id);

  // Check auto-approval eligibility for each available membership.
  // This runs 2-3 queries per membership (N+1), but the number of available
  // memberships is typically very small (2-5), so batching isn't worth the complexity.
  const availableMemberships = await Promise.all(
    availableMembershipsRaw.map(async (m) => ({
      ...m,
      willAutoApprove: await checkAutoApprovalEligibility(db, user.id, m),
    })),
  );

  return {
    user,
    memberships,
    availableMemberships,
    // Valid aalto.fi email (primary or secondary)
    ...pickStudentEmail(user.email, await getUserSecondaryEmails(user.id)),
    needsPersonalEmail: !isPersonalEmailPromptDismissed(event, user.id) && (await needsPersonalEmail(user)),
  };
};
