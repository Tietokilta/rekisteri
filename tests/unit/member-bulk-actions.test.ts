import { describe, it, expect } from "vitest";
import type { MemberStatus } from "../../src/lib/shared/enums";
import { countSelectedMembersByStatus } from "../../src/lib/shared/member-bulk-actions";

const now = new Date("2026-10-21T12:00:00Z");
const ended = new Date("2026-07-31");
const ongoing = new Date("2027-07-31");

type Selected = { status: MemberStatus; membershipEndTime: Date | null; notRenewed: boolean };

function offered(members: Selected[]) {
  const counts = countSelectedMembersByStatus(members, now);
  return {
    approve: counts.awaitingApproval + counts.awaitingPayment,
    deemResigned: counts.eligibleForDeemResigned,
    skippedAsRenewed: counts.renewed,
  };
}

describe("countSelectedMembersByStatus", () => {
  it.for<Selected & { name: string; approve: number; deemResigned: number; skippedAsRenewed: number }>([
    {
      name: "an application",
      status: "awaiting_approval",
      membershipEndTime: ongoing,
      notRenewed: false,
      approve: 1,
      deemResigned: 0,
      skippedAsRenewed: 0,
    },
    {
      name: "an unpaid purchase",
      status: "awaiting_payment",
      membershipEndTime: ongoing,
      notRenewed: false,
      approve: 1,
      deemResigned: 0,
      skippedAsRenewed: 0,
    },
    {
      // The row shows the newer checkout; the lapsed row behind it is still up for resignation
      name: "an unpaid purchase by someone who didn't renew",
      status: "awaiting_payment",
      membershipEndTime: ongoing,
      notRenewed: true,
      approve: 1,
      deemResigned: 1,
      skippedAsRenewed: 0,
    },
    {
      name: "an active member whose period ended and who didn't renew",
      status: "active",
      membershipEndTime: ended,
      notRenewed: true,
      approve: 0,
      deemResigned: 1,
      skippedAsRenewed: 0,
    },
    {
      name: "an active member whose period ended and who renewed",
      status: "active",
      membershipEndTime: ended,
      notRenewed: false,
      approve: 0,
      deemResigned: 0,
      skippedAsRenewed: 1,
    },
    {
      name: "an active member in a running period",
      status: "active",
      membershipEndTime: ongoing,
      notRenewed: false,
      approve: 0,
      deemResigned: 0,
      skippedAsRenewed: 0,
    },
    {
      name: "an active member with no period",
      status: "active",
      membershipEndTime: null,
      notRenewed: false,
      approve: 0,
      deemResigned: 0,
      skippedAsRenewed: 0,
    },
    {
      name: "a resigned member",
      status: "resigned",
      membershipEndTime: ended,
      notRenewed: false,
      approve: 0,
      deemResigned: 0,
      skippedAsRenewed: 0,
    },
    {
      name: "a rejected member",
      status: "rejected",
      membershipEndTime: ended,
      notRenewed: false,
      approve: 0,
      deemResigned: 0,
      skippedAsRenewed: 0,
    },
  ])(
    "offers $approve approve and $deemResigned deem resigned, skipping $skippedAsRenewed, for $name",
    ({ status, membershipEndTime, notRenewed, approve, deemResigned, skippedAsRenewed }) => {
      expect(offered([{ status, membershipEndTime, notRenewed }])).toEqual({ approve, deemResigned, skippedAsRenewed });
    },
  );

  it("offers both actions for a mixed selection", () => {
    expect(
      offered([
        { status: "active", membershipEndTime: ended, notRenewed: true },
        { status: "active", membershipEndTime: ended, notRenewed: false },
        { status: "awaiting_approval", membershipEndTime: ongoing, notRenewed: false },
        { status: "awaiting_payment", membershipEndTime: ongoing, notRenewed: false },
        { status: "resigned", membershipEndTime: ended, notRenewed: false },
      ]),
    ).toEqual({ approve: 2, deemResigned: 1, skippedAsRenewed: 1 });
  });
});
