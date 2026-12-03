import { describe, it, expect } from "vitest";
import type { MemberStatus } from "../../src/lib/shared/enums";
import { countSelectedMembersByStatus } from "../../src/lib/shared/member-bulk-actions";

const now = new Date("2026-10-21T12:00:00Z");
const ended = new Date("2026-07-31");
const ongoing = new Date("2027-07-31");

function offered(members: { status: MemberStatus; membershipEndTime: Date | null }[]) {
  const counts = countSelectedMembersByStatus(members, now);
  return {
    approve: counts.awaitingApproval + counts.awaitingPayment,
    deemResigned: counts.eligibleForDeemResigned,
  };
}

describe("countSelectedMembersByStatus", () => {
  it.for<{ name: string; status: MemberStatus; membershipEndTime: Date | null; approve: number; deemResigned: number }>(
    [
      { name: "an application", status: "awaiting_approval", membershipEndTime: ongoing, approve: 1, deemResigned: 0 },
      {
        name: "an unpaid purchase",
        status: "awaiting_payment",
        membershipEndTime: ongoing,
        approve: 1,
        deemResigned: 0,
      },
      {
        name: "an active member whose period ended",
        status: "active",
        membershipEndTime: ended,
        approve: 0,
        deemResigned: 1,
      },
      {
        name: "an active member in a running period",
        status: "active",
        membershipEndTime: ongoing,
        approve: 0,
        deemResigned: 0,
      },
      {
        name: "an active member with no period",
        status: "active",
        membershipEndTime: null,
        approve: 0,
        deemResigned: 0,
      },
      { name: "a resigned member", status: "resigned", membershipEndTime: ended, approve: 0, deemResigned: 0 },
      { name: "a rejected member", status: "rejected", membershipEndTime: ended, approve: 0, deemResigned: 0 },
    ],
  )(
    "offers $approve approve and $deemResigned deem resigned for $name",
    ({ status, membershipEndTime, approve, deemResigned }) => {
      expect(offered([{ status, membershipEndTime }])).toEqual({ approve, deemResigned });
    },
  );

  it("offers both actions for a mixed selection", () => {
    expect(
      offered([
        { status: "active", membershipEndTime: ended },
        { status: "awaiting_approval", membershipEndTime: ongoing },
        { status: "awaiting_payment", membershipEndTime: ongoing },
        { status: "resigned", membershipEndTime: ended },
      ]),
    ).toEqual({ approve: 2, deemResigned: 1 });
  });
});
