import { describe, it, expect } from "vitest";
import type { MemberStatus } from "../../src/lib/shared/enums";
import { countSelectedMembersByStatus } from "../../src/lib/shared/member-bulk-actions";

type Selected = { status: MemberStatus; endedActive: boolean; notRenewed: boolean };

function offered(members: Selected[]) {
  const counts = countSelectedMembersByStatus(members);
  return {
    approve: counts.awaitingApproval + counts.awaitingPayment,
    deemResigned: counts.eligibleForDeemResigned,
    skippedAsRenewed: counts.renewed,
  };
}

describe("countSelectedMembersByStatus", () => {
  // `status` is the row the table shows, the holder's newest membership
  it.for<Selected & { name: string; approve: number; deemResigned: number; skippedAsRenewed: number }>([
    {
      name: "an application",
      status: "awaiting_approval",
      endedActive: false,
      notRenewed: false,
      approve: 1,
      deemResigned: 0,
      skippedAsRenewed: 0,
    },
    {
      name: "an unpaid purchase",
      status: "awaiting_payment",
      endedActive: false,
      notRenewed: false,
      approve: 1,
      deemResigned: 0,
      skippedAsRenewed: 0,
    },
    {
      // The lapsed row behind the newer checkout is still up for resignation
      name: "an unpaid purchase by someone who didn't renew",
      status: "awaiting_payment",
      endedActive: true,
      notRenewed: true,
      approve: 1,
      deemResigned: 1,
      skippedAsRenewed: 0,
    },
    {
      name: "an active member whose period ended and who didn't renew",
      status: "active",
      endedActive: true,
      notRenewed: true,
      approve: 0,
      deemResigned: 1,
      skippedAsRenewed: 0,
    },
    {
      name: "an honorary member whose old period ended",
      status: "active",
      endedActive: true,
      notRenewed: false,
      approve: 0,
      deemResigned: 0,
      skippedAsRenewed: 1,
    },
    {
      // The table shows the renewal, and the ended row behind it is skipped
      name: "a member who switched type and awaits approval",
      status: "awaiting_approval",
      endedActive: true,
      notRenewed: false,
      approve: 1,
      deemResigned: 0,
      skippedAsRenewed: 1,
    },
    {
      name: "an active member in a running period",
      status: "active",
      endedActive: false,
      notRenewed: false,
      approve: 0,
      deemResigned: 0,
      skippedAsRenewed: 0,
    },
    {
      name: "a resigned member",
      status: "resigned",
      endedActive: false,
      notRenewed: false,
      approve: 0,
      deemResigned: 0,
      skippedAsRenewed: 0,
    },
    {
      name: "a rejected member",
      status: "rejected",
      endedActive: false,
      notRenewed: false,
      approve: 0,
      deemResigned: 0,
      skippedAsRenewed: 0,
    },
  ])(
    "offers $approve approve and $deemResigned deem resigned, skipping $skippedAsRenewed, for $name",
    ({ status, endedActive, notRenewed, approve, deemResigned, skippedAsRenewed }) => {
      expect(offered([{ status, endedActive, notRenewed }])).toEqual({ approve, deemResigned, skippedAsRenewed });
    },
  );

  it("offers both actions for a mixed selection", () => {
    expect(
      offered([
        { status: "active", endedActive: true, notRenewed: true },
        { status: "active", endedActive: true, notRenewed: false },
        { status: "awaiting_approval", endedActive: false, notRenewed: false },
        { status: "awaiting_payment", endedActive: false, notRenewed: false },
        { status: "resigned", endedActive: false, notRenewed: false },
      ]),
    ).toEqual({ approve: 2, deemResigned: 1, skippedAsRenewed: 1 });
  });
});
