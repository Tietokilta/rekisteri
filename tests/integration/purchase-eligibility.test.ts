import assert from "node:assert";
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { createTestDatabase, stopTestDatabase, type TestDatabase } from "../utils/db";
import { submitForm, type RemoteUser } from "../utils/call-remote";
import * as table from "#lib/server/db/schema.js";
import type { MemberStatus } from "#lib/shared/enums.js";
import { getLL } from "#lib/server/i18n.js";
import {
  getPurchasableMemberships,
  latestBlockingEndTime,
  startsAfterBlockingMemberships,
} from "../../src/lib/server/membership/eligibility";

vi.mock("#lib/server/payment/index.js", () => ({ stripe: {} }));

const LL = getLL("fi");
const now = new Date("2026-10-21T12:00:00Z");
const UNPURCHASABLE_TYPE = "eligibility-association";

let testDb: TestDatabase;
let db: TestDatabase["db"];
let payMembership: typeof import("../../src/routes/[locale=locale]/(app)/new/data.remote").payMembership;

// Membership periods by academic year: period(0) is 2040–2041
const year = 2040;
function period(offsetYears = 0) {
  return {
    startTime: new Date(Date.UTC(year + offsetYears, 7, 1)),
    endTime: new Date(Date.UTC(year + offsetYears + 1, 6, 31)),
  };
}

async function createMembership(
  overrides: Partial<typeof table.membership.$inferInsert> & { startTime: Date; endTime: Date },
) {
  const id = crypto.randomUUID();
  // A type of its own, as each type has only one period per start date
  await db.insert(table.membershipType).values({ id: `type-${id}`, name: { fi: "Testi", en: "Test" } });
  await db.insert(table.membership).values({
    id,
    membershipTypeId: `type-${id}`,
    stripePriceId: "price_test",
    requiresStudentVerification: false,
    ...overrides,
  });
  return id;
}

async function createUser(memberships: { membershipId: string; status: MemberStatus }[] = []): Promise<RemoteUser> {
  const id = crypto.randomUUID();
  const [user] = await db
    .insert(table.user)
    .values({ id, email: `${id}@example.com`, adminRole: "none" })
    .returning();
  for (const { membershipId, status } of memberships) {
    await db.insert(table.member).values({ id: crypto.randomUUID(), userId: id, membershipId, status });
  }
  assert(user);
  return user;
}

async function purchasableIds(userId: string) {
  return (await getPurchasableMemberships(db, userId, now)).map((m) => m.id);
}

beforeAll(async () => {
  testDb = await createTestDatabase();
  db = testDb.db;
  await db
    .insert(table.membershipType)
    .values([{ id: UNPURCHASABLE_TYPE, name: { fi: "Yhdistys", en: "Association" }, purchasable: false }]);

  // The remote function reads the app's own DB module, so point it at this file's database first
  const { env } = await import("../../src/lib/server/env");
  Object.assign(env, { DATABASE_URL: testDb.connectionUri });
  ({ payMembership } = await import("../../src/routes/[locale=locale]/(app)/new/data.remote"));
});

afterAll(async () => {
  await stopTestDatabase(testDb);
});

describe("startsAfterBlockingMemberships", () => {
  const end = new Date("2027-07-31");

  it("allows any start when nothing blocks", () => {
    expect(startsAfterBlockingMemberships(new Date("2020-01-01"), null)).toBe(true);
  });

  it("allows a start exactly when the blocking membership ends", () => {
    expect(startsAfterBlockingMemberships(end, end)).toBe(true);
  });

  it("rejects a start before the blocking membership ends", () => {
    expect(startsAfterBlockingMemberships(new Date("2027-07-30"), end)).toBe(false);
  });
});

describe("getPurchasableMemberships", () => {
  it("offers a priced period of a purchasable type to a user with no memberships", async () => {
    const id = await createMembership(period(0));
    const user = await createUser();

    expect(await purchasableIds(user.id)).toContain(id);
  });

  it.for<{ status: MemberStatus; offered: boolean }>([
    { status: "active", offered: false },
    { status: "awaiting_payment", offered: false },
    { status: "awaiting_approval", offered: false },
    { status: "rejected", offered: true },
    { status: "resigned", offered: true },
  ])("a $status membership for the period offers it again: $offered", async ({ status, offered }) => {
    const id = await createMembership(period(0));
    const user = await createUser([{ membershipId: id, status }]);

    expect((await purchasableIds(user.id)).includes(id)).toBe(offered);
  });

  it("blocks a later period that starts before the active membership ends", async () => {
    const held = await createMembership(period(0));
    const overlapping = await createMembership({
      startTime: new Date(Date.UTC(year + 1, 0, 1)),
      endTime: new Date(Date.UTC(year + 1, 11, 31)),
    });
    const user = await createUser([{ membershipId: held, status: "active" }]);

    expect(await purchasableIds(user.id)).not.toContain(overlapping);
  });

  it("offers a period that starts exactly when the active membership ends", async () => {
    const held = await createMembership(period(0));
    const next = await createMembership({ startTime: period(0).endTime, endTime: period(1).endTime });
    const user = await createUser([{ membershipId: held, status: "active" }]);

    expect(await purchasableIds(user.id)).toContain(next);
  });

  it("counts only the latest blocking membership, not earlier or non-blocking ones", async () => {
    const earlier = await createMembership(period(0));
    const later = await createMembership(period(1));
    const resignedLatest = await createMembership(period(2));
    const user = await createUser([
      { membershipId: earlier, status: "active" },
      { membershipId: later, status: "awaiting_approval" },
      { membershipId: resignedLatest, status: "resigned" },
    ]);

    expect(await latestBlockingEndTime(db, user.id)).toEqual(period(1).endTime);
  });

  it("leaves out ended periods, periods without a price and non-purchasable types", async () => {
    const ended = await createMembership({ startTime: new Date("2025-01-01"), endTime: new Date("2026-01-01") });
    const unpriced = await createMembership({ ...period(0), stripePriceId: null });
    const association = await createMembership({ ...period(0), membershipTypeId: UNPURCHASABLE_TYPE });
    const offered = await createMembership(period(0));
    const user = await createUser();

    const ids = await purchasableIds(user.id);
    expect(ids).toContain(offered);
    expect(ids).not.toContain(ended);
    expect(ids).not.toContain(unpriced);
    expect(ids).not.toContain(association);
  });
});

it("refuses a stale selection when the membership period ends at checkout", async () => {
  const { createSession } = await import("../../src/lib/server/payment/session");
  const dates = period(0);
  const id = await createMembership(dates);
  const user = await createUser();
  expect(await purchasableIds(user.id)).toContain(id);

  vi.setSystemTime(dates.endTime);
  try {
    await expect(createSession(user.id, id, "fi")).rejects.toThrow("expired membership period");
  } finally {
    vi.useRealTimers();
  }
});

describe("payMembership", () => {
  it("refuses a period that overlaps the user's active membership", async () => {
    const held = await createMembership(period(0));
    const overlapping = await createMembership({
      startTime: new Date(Date.UTC(year + 1, 0, 1)),
      endTime: new Date(Date.UTC(year + 1, 11, 31)),
    });
    const user = await createUser([{ membershipId: held, status: "active" }]);

    const output = await submitForm(payMembership, { membershipId: overlapping, description: "x" }, user);

    expect(output.issues?.map((i) => i.message)).toEqual([LL.membership.alreadyHaveMembershipForPeriod()]);
  });

  it("lets a resigned member buy the same period again", async () => {
    const id = await createMembership(period(0));
    const user = await createUser([{ membershipId: id, status: "resigned" }]);

    // Leaving out the description stops the purchase at the next check, before Stripe
    const output = await submitForm(payMembership, { membershipId: id }, user);

    expect(output.issues?.map((i) => i.message)).toEqual([LL.membership.descriptionRequired()]);
  });
});
