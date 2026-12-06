import type { MemberStatus } from "./enums.js";

type SelectedMember = { status: MemberStatus; membershipEndTime: Date | null };

/** Whether a membership period has ended (its end time is in the past) */
export function isMembershipPeriodEnded(endTime: Date | null, now: Date = new Date()): boolean {
  if (!endTime) return false;
  return endTime < now;
}

/**
 * Counts the selected members by status, deciding which bulk actions the toolbar offers: approve for
 * applications (awaiting approval or payment), deem resigned for active members whose period has ended.
 */
export function countSelectedMembersByStatus(members: SelectedMember[], now: Date = new Date()) {
  const counts = {
    awaitingApproval: 0,
    active: 0,
    awaitingPayment: 0,
    resigned: 0,
    rejected: 0,
    eligibleForDeemResigned: 0,
  };

  for (const member of members) {
    switch (member.status) {
      case "awaiting_approval":
        counts.awaitingApproval++;
        break;
      case "active":
        counts.active++;
        if (isMembershipPeriodEnded(member.membershipEndTime, now)) {
          counts.eligibleForDeemResigned++;
        }
        break;
      case "awaiting_payment":
        counts.awaitingPayment++;
        break;
      case "resigned":
        counts.resigned++;
        break;
      case "rejected":
        counts.rejected++;
        break;
    }
  }

  return counts;
}
