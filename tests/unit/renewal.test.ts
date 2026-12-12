import assert from "node:assert";
import { describe, it, expect } from "vitest";
import type { MemberStatus } from "../../src/lib/shared/enums";
import { isNotRenewed, isSupersededByRenewal, type RenewalEntry } from "../../src/lib/shared/renewal";

// The board's §8 round on 7.12.2026: the 2025–26 period has ended and 2026–27 is running
const now = new Date("2026-12-07T10:00:00Z");
const periods = {
  "2024": new Date("2025-07-31"),
  "2025": new Date("2026-07-31"),
  "2026": new Date("2027-07-31"),
  forever: new Date("2100-07-31"),
};

function row(id: string, status: MemberStatus, period: keyof typeof periods | null, purchasable = true): RenewalEntry {
  return { id, status, endTime: period ? periods[period] : null, purchasable };
}

describe("isNotRenewed", () => {
  // `rows` are all of one holder's member rows; the first is the one the board looks at
  it.for<{ name: string; rows: RenewalEntry[]; notRenewed: boolean }>([
    { name: "a member who didn't renew", rows: [row("a", "active", "2025")], notRenewed: true },
    {
      name: "a member who renewed the same type",
      rows: [row("a", "active", "2025"), row("b", "active", "2026")],
      notRenewed: false,
    },
    {
      name: "a member who switched type and awaits approval",
      rows: [row("a", "active", "2025"), row("b", "awaiting_approval", "2026")],
      notRenewed: false,
    },
    {
      name: "a member whose renewal was rejected",
      rows: [row("a", "active", "2025"), row("b", "rejected", "2026")],
      notRenewed: true,
    },
    {
      name: "a member with an unpaid checkout",
      rows: [row("a", "active", "2025"), row("b", "awaiting_payment", "2026")],
      notRenewed: true,
    },
    {
      // Any active row keeps someone a member, so the older row goes with the last one
      name: "an older active row when the later one also lapsed",
      rows: [row("a", "active", "2024"), row("b", "active", "2025")],
      notRenewed: true,
    },
    {
      name: "a former member who is now honorary",
      rows: [row("a", "active", "2025"), row("b", "active", "forever", false)],
      notRenewed: false,
    },
    {
      name: "an honorary member recorded by year",
      rows: [row("a", "active", "2025", false)],
      notRenewed: false,
    },
    {
      name: "an honorary membership awaiting approval",
      rows: [row("a", "active", "2025"), row("b", "awaiting_approval", "forever", false)],
      notRenewed: false,
    },
    { name: "a member in a running period", rows: [row("a", "active", "2026")], notRenewed: false },
    { name: "a member with no period", rows: [row("a", "active", null)], notRenewed: false },
    { name: "an application", rows: [row("a", "awaiting_approval", "2025")], notRenewed: false },
    { name: "a member already resigned", rows: [row("a", "resigned", "2025")], notRenewed: false },
  ])("is $notRenewed for $name", ({ rows, notRenewed }) => {
    const [first] = rows;
    assert(first);
    expect(isNotRenewed(first, rows, now)).toBe(notRenewed);
  });
});

describe("isSupersededByRenewal", () => {
  // `rows` are all of one holder's member rows; the first is the one the membership page lists
  it.for<{ name: string; rows: RenewalEntry[]; superseded: boolean }>([
    {
      name: "an ended row renewed with the same type",
      rows: [row("a", "active", "2025"), row("b", "active", "2026")],
      superseded: true,
    },
    {
      name: "an ended row followed by a different type",
      rows: [row("a", "active", "2025"), row("b", "active", "2026", false)],
      superseded: true,
    },
    {
      name: "an ended row with a renewal awaiting approval",
      rows: [row("a", "active", "2025"), row("b", "awaiting_approval", "2026")],
      superseded: true,
    },
    {
      name: "an ended row whose renewal was rejected",
      rows: [row("a", "active", "2025"), row("b", "rejected", "2026")],
      superseded: false,
    },
    {
      name: "an ended row with a renewal awaiting payment",
      rows: [row("a", "active", "2025"), row("b", "awaiting_payment", "2026")],
      superseded: false,
    },
    { name: "an ended row with no renewal", rows: [row("a", "active", "2025")], superseded: false },
    {
      name: "a running row with next year already bought",
      rows: [row("a", "active", "2026"), row("b", "active", "forever")],
      superseded: false,
    },
    {
      name: "a resigned row",
      rows: [row("a", "resigned", "2025"), row("b", "active", "2026")],
      superseded: false,
    },
  ])("is $superseded for $name", ({ rows, superseded }) => {
    const [first] = rows;
    assert(first);
    expect(isSupersededByRenewal(first, rows, now)).toBe(superseded);
  });
});
