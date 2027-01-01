import { dev } from "$app/env";
import { env } from "#lib/server/env.js";
import { redirect } from "@sveltejs/kit";
import type { PageServerLoad } from "./$types";
import { setAccountSwitchNotice } from "#lib/server/auth/account-switch-notice.js";
import { signInHref } from "#lib/server/auth/sign-in-next.js";
import { db } from "#lib/server/db/index.js";
import * as table from "#lib/server/db/schema.js";
import { eq, desc } from "drizzle-orm";
import { getUserSecondaryEmails, needsPersonalEmail, pickStudentEmail } from "#lib/server/auth/secondary-email.js";
import { isPersonalEmailPromptDismissed } from "#lib/server/auth/personal-email-prompt.js";
import { getPurchasableMemberships, startsAfterBlockingMemberships } from "#lib/server/membership/eligibility.js";
import { checkAutoApprovalEligibility } from "#lib/server/payment/auto-approval.js";
import { route } from "#lib/ROUTES.js";
import { withNext } from "#lib/utils/next.js";
import { BLOCKING_MEMBER_STATUSES } from "#lib/shared/enums.js";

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
    .orderBy(desc(table.membership.startTime), table.member.id);

  const memberships = result.map((m) => ({
    ...m.membership,
    membershipType: m.membership_type,
    status: m.member.status,
  }));

  async function redirectWithNotice(destination: string): Promise<never> {
    // The layout consumes the one-time notice even when this page redirects.
    const { accountSwitch } = await event.parent();
    if (accountSwitch) setAccountSwitchNotice(event, accountSwitch);
    redirect(303, destination);
  }

  // An existing application or membership can be managed from the dashboard.
  const requested = event.url.searchParams.get("membership");
  const blocking = result.filter(({ member }) => BLOCKING_MEMBER_STATUSES.has(member.status));
  let existing = blocking.find(({ member }) => member.membershipId === requested);
  if (requested && !existing && blocking.length) {
    const [period] = await db
      .select({ startTime: table.membership.startTime, endTime: table.membership.endTime })
      .from(table.membership)
      .where(eq(table.membership.id, requested));
    if (period && period.endTime > new Date()) {
      // Prefer an overlapping period over a later renewal.
      const blockers = blocking
        .filter(({ membership }) => !startsAfterBlockingMemberships(period.startTime, membership.endTime))
        .toSorted((a, b) => b.membership.endTime.getTime() - a.membership.endTime.getTime());
      existing = blockers.find(({ membership }) => membership.startTime < period.endTime) ?? blockers[0];
    }
  }
  if (existing) {
    event.cookies.set("join_existing", existing.member.id, {
      path: "/",
      maxAge: 60,
      httpOnly: true,
      sameSite: "lax",
      secure: !dev && !env.TEST,
    });
    return redirectWithNotice(route("/[locale=locale]", { locale: event.locals.locale }));
  }

  const availableMembershipsRaw = await getPurchasableMemberships(db, user.id);
  const selection = availableMembershipsRaw.find((m) => m.id === requested);
  if (selection && !(user.firstNames && user.lastName && user.homeMunicipality)) {
    const profile = route("/[locale=locale]/settings/profile", { locale: event.locals.locale });
    return redirectWithNotice(withNext(profile, event.url.pathname + event.url.search));
  }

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
    selectedMembershipId: selection?.id,
    memberships,
    availableMemberships,
    // Valid aalto.fi email (primary or secondary)
    ...pickStudentEmail(user.email, await getUserSecondaryEmails(user.id)),
    needsPersonalEmail: !isPersonalEmailPromptDismissed(event, user.id) && (await needsPersonalEmail(user)),
  };
};
