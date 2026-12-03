import type { MemberStatus } from "./enums.js";

/** `notRenewed`: the holder has an ended active row and no renewal (see isNotRenewed in renewal.ts) */
type SelectedMember = { status: MemberStatus; membershipEndTime: Date | null; notRenewed: boolean };

/** Whether a membership period has ended (its end time is in the past) */
function isMembershipPeriodEnded(endTime: Date | null, now: Date = new Date()): boolean {
  if (!endTime) return false;
  return endTime < now;
}

/**
 * Counts the selected members by status, deciding which bulk actions the toolbar offers: approve for
 * applications (awaiting approval or payment), deem resigned for members who didn't renew. `renewed` counts
 * active members whose period ended but who renewed or are honorary, which deem resigned skips.
 */
export function countSelectedMembersByStatus(members: SelectedMember[], now: Date = new Date()) {
  const counts = {
    awaitingApproval: 0,
    active: 0,
    awaitingPayment: 0,
    resigned: 0,
    rejected: 0,
    eligibleForDeemResigned: 0,
    renewed: 0,
  };

  for (const member of members) {
    // The shown row can be a newer unpaid checkout while an older active row lapsed
    if (member.notRenewed) counts.eligibleForDeemResigned++;
    switch (member.status) {
      case "awaiting_approval":
        counts.awaitingApproval++;
        break;
      case "active":
        counts.active++;
        if (isMembershipPeriodEnded(member.membershipEndTime, now) && !member.notRenewed) {
          counts.renewed++;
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
