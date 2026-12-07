import type { MemberStatus } from "./enums.js";

/**
 * A selected table row: the status of the holder's primary membership, and two flags over all of the
 * holder's memberships, since the primary one can be a newer row than the one that lapsed.
 * `endedActive`: some active row's period has ended. `notRenewed`: such a row is up for the §8 round
 * (see isNotRenewed in renewal.ts).
 */
type SelectedMember = { status: MemberStatus; endedActive: boolean; notRenewed: boolean };

/**
 * Counts the selected members by status, deciding which bulk actions the toolbar offers: approve for
 * applications (awaiting approval or payment), deem resigned for members who didn't renew. `renewed` counts
 * members with an ended active row who renewed or are honorary, which deem resigned skips.
 */
export function countSelectedMembersByStatus(members: SelectedMember[]) {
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
    if (member.notRenewed) counts.eligibleForDeemResigned++;
    else if (member.endedActive) counts.renewed++;
    switch (member.status) {
      case "awaiting_approval":
        counts.awaitingApproval++;
        break;
      case "active":
        counts.active++;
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
