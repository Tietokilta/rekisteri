import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { eq, inArray } from "drizzle-orm";
import { createTestDatabase, stopTestDatabase, type TestDatabase } from "./utils/db";
import * as table from "#lib/server/db/schema.js";
import { findRenewedOrExemptMemberIds } from "#lib/server/renewal.js";
import { isNotRenewed } from "#lib/shared/renewal.js";

// The bulk command runs against the test database, as the signed-in admin below
const runtime = vi.hoisted(() => ({ db: undefined as unknown, event: undefined as unknown }));
vi.mock("$app/env", () => ({ dev: false, building: false, browser: false, version: "test" }));
vi.mock("$app/server", () => ({
  // Calls the handler directly; SvelteKit's remote module check only needs the marker
  command: (_schema: unknown, fn: (input: unknown) => unknown) => Object.assign(fn, { __: { type: "command" } }),
  getRequestEvent: () => runtime.event,
}));
vi.mock("#lib/server/db/index.js", () => ({
  get db() {
    return runtime.db;
  },
}));
vi.mock("#lib/server/payment/index.js", () => ({ stripe: {} }));
vi.mock("#lib/server/emails/index.js", () => ({ sendMemberEmail: vi.fn() }));

const { bulkMarkMembersResigned } = await import("../src/routes/[locale=locale]/(app)/admin/members/data.remote");

// Fixed in the past, so the 2025–26 period has ended and 2026–27 is running
const NOW = new Date("2026-12-07T10:00:00Z");

/**
 * The board's §8 round (7.12.2026) deems resigned the members who haven't paid this year's fee.
 * A person renewed when they hold a later membership of any type that is active or awaiting approval;
 * honorary members owe no fee and are never up for resignation.
 */
describe("renewal rule for the §8 resignation round", () => {
  let testDb: TestDatabase;

  // One member row per scenario, keyed by the row the board would select (each person's 2025–26 row)
  const rows = {
    renewedSameType: "m-renewed-same-type",
    switchedType: "m-switched-type",
    rejectedRenewal: "m-rejected-renewal",
    pendingPayment: "m-pending-payment",
    notRenewed: "m-not-renewed",
    honoraryIndefinite: "m-honorary-indefinite",
    honoraryYearly: "m-honorary-yearly",
    // Never resigned since 2024–25, and didn't renew: both active rows keep them a member
    multiYearOld: "m-multi-2024",
    multiYear: "m-multi-2025",
  };

  beforeAll(async () => {
    testDb = await createTestDatabase();
    const { db } = testDb;

    await db.insert(table.membershipType).values([
      { id: "test-varsinainen", name: { fi: "Varsinainen jäsen", en: "Regular member" } },
      { id: "test-alumni", name: { fi: "Alumnijäsen", en: "Alumni member" } },
      { id: "test-kunnia", name: { fi: "Kunniajäsen", en: "Honorary member" }, purchasable: false },
    ]);
    await db.insert(table.membership).values([
      {
        id: "v-2024",
        membershipTypeId: "test-varsinainen",
        startTime: new Date("2024-08-01"),
        endTime: new Date("2025-07-31"),
      },
      {
        id: "v-2025",
        membershipTypeId: "test-varsinainen",
        startTime: new Date("2025-08-01"),
        endTime: new Date("2026-07-31"),
      },
      {
        id: "v-2026",
        membershipTypeId: "test-varsinainen",
        startTime: new Date("2026-08-01"),
        endTime: new Date("2027-07-31"),
      },
      {
        id: "a-2026",
        membershipTypeId: "test-alumni",
        startTime: new Date("2026-08-01"),
        endTime: new Date("2027-07-31"),
      },
      // Honorary membership both ways it can be recorded: one open-ended period, or a yearly one
      {
        id: "k-forever",
        membershipTypeId: "test-kunnia",
        startTime: new Date("2010-08-01"),
        endTime: new Date("2100-07-31"),
      },
      {
        id: "k-2025",
        membershipTypeId: "test-kunnia",
        startTime: new Date("2025-08-01"),
        endTime: new Date("2026-07-31"),
      },
    ]);

    const people = [
      {
        userId: "u-renewed",
        rows: [
          [rows.renewedSameType, "v-2025", "active"],
          ["m-renewed-2026", "v-2026", "active"],
        ],
      },
      // Varsinainen 2025–26, then applied as Alumni for 2026–27 and the board hasn't approved yet
      {
        userId: "u-switched",
        rows: [
          [rows.switchedType, "v-2025", "active"],
          ["m-switched-2026", "a-2026", "awaiting_approval"],
        ],
      },
      {
        userId: "u-rejected",
        rows: [
          [rows.rejectedRenewal, "v-2025", "active"],
          ["m-rejected-2026", "v-2026", "rejected"],
        ],
      },
      {
        userId: "u-pending",
        rows: [
          [rows.pendingPayment, "v-2025", "active"],
          ["m-pending-2026", "v-2026", "awaiting_payment"],
        ],
      },
      { userId: "u-lapsed", rows: [[rows.notRenewed, "v-2025", "active"]] },
      // Paid as a student, later made honorary
      {
        userId: "u-honorary",
        rows: [
          [rows.honoraryIndefinite, "v-2025", "active"],
          ["m-honorary-forever", "k-forever", "active"],
        ],
      },
      { userId: "u-honorary-yearly", rows: [[rows.honoraryYearly, "k-2025", "active"]] },
      {
        userId: "u-multi",
        rows: [
          [rows.multiYearOld, "v-2024", "active"],
          [rows.multiYear, "v-2025", "active"],
        ],
      },
    ] as const;

    await db
      .insert(table.user)
      .values([
        { id: "u-admin", email: "admin@example.com", adminRole: "admin" },
        ...people.map((p) => ({ id: p.userId, email: `${p.userId}@example.com` })),
      ]);
    await db
      .insert(table.member)
      .values(
        people.flatMap((p) =>
          p.rows.map(([id, membershipId, status]) => ({ id, userId: p.userId, membershipId, status })),
        ),
      );

    runtime.db = db;
    runtime.event = {
      locals: { session: { id: "s" }, user: { id: "u-admin", adminRole: "admin" }, locale: "en" },
      getClientAddress: () => "127.0.0.1",
      request: new Request("http://localhost/"),
    };
    // The bulk command reads the clock; only Date is faked, so the database driver's timers still run
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NOW);
  });

  afterAll(async () => {
    vi.useRealTimers();
    if (testDb) await stopTestDatabase(testDb);
  });

  it("finds the rows of members who renewed or are honorary", async () => {
    const skipped = await findRenewedOrExemptMemberIds(testDb.db, Object.values(rows), NOW);

    expect([...skipped].toSorted()).toEqual(
      [rows.renewedSameType, rows.switchedType, rows.honoraryIndefinite, rows.honoraryYearly].toSorted(),
    );
  });

  it("counts a switch to another type awaiting approval as renewed", async () => {
    expect(await findRenewedOrExemptMemberIds(testDb.db, [rows.switchedType], NOW)).toEqual(
      new Set([rows.switchedType]),
    );
  });

  it("doesn't count a rejected renewal or an unpaid checkout", async () => {
    expect(await findRenewedOrExemptMemberIds(testDb.db, [rows.rejectedRenewal, rows.pendingPayment], NOW)).toEqual(
      new Set(),
    );
  });

  it("resigns an older active row along with the last one when the holder didn't renew", async () => {
    expect(await findRenewedOrExemptMemberIds(testDb.db, [rows.multiYearOld, rows.multiYear], NOW)).toEqual(new Set());
  });

  it("matches the filter's rule for each scenario row", async () => {
    const all = await testDb.db
      .select({
        id: table.member.id,
        userId: table.member.userId,
        status: table.member.status,
        endTime: table.membership.endTime,
        purchasable: table.membershipType.purchasable,
      })
      .from(table.member)
      .innerJoin(table.membership, eq(table.member.membershipId, table.membership.id))
      .innerJoin(table.membershipType, eq(table.membership.membershipTypeId, table.membershipType.id));

    const notRenewed = Object.values(rows).filter((id) => {
      const row = all.find((r) => r.id === id);
      return (
        row &&
        isNotRenewed(
          row,
          all.filter((r) => r.userId === row.userId),
          NOW,
        )
      );
    });

    expect(notRenewed.toSorted()).toEqual(
      [rows.rejectedRenewal, rows.pendingPayment, rows.notRenewed, rows.multiYearOld, rows.multiYear].toSorted(),
    );
  });

  it("skips renewers the client sends and records only the processed rows", async () => {
    const sent = [
      rows.notRenewed,
      rows.multiYearOld,
      rows.multiYear,
      rows.renewedSameType,
      rows.switchedType,
      rows.honoraryIndefinite,
    ];
    const resigned = [rows.notRenewed, rows.multiYearOld, rows.multiYear];

    const result = await bulkMarkMembersResigned({ memberIds: sent, reason: "§8" });

    expect(result).toMatchObject({ processedCount: 3, renewedCount: 3 });
    const statuses = await testDb.db
      .select({ id: table.member.id, status: table.member.status })
      .from(table.member)
      .where(inArray(table.member.id, sent));
    expect(Object.fromEntries(statuses.map((s) => [s.id, s.status]))).toEqual({
      [rows.notRenewed]: "resigned",
      [rows.multiYearOld]: "resigned",
      [rows.multiYear]: "resigned",
      [rows.renewedSameType]: "active",
      [rows.switchedType]: "active",
      [rows.honoraryIndefinite]: "active",
    });

    const [entry] = await testDb.db
      .select()
      .from(table.auditLog)
      .where(eq(table.auditLog.action, "member.bulk_deem_resigned"));
    expect(entry?.metadata).toMatchObject({
      memberIds: expect.toSatisfy((ids: string[]) => ids.toSorted().join(",") === resigned.toSorted().join(",")),
      requestedCount: 6,
      processedCount: 3,
    });
  });

  it("refuses a request where everyone renewed", async () => {
    await expect(bulkMarkMembersResigned({ memberIds: [rows.renewedSameType] })).rejects.toMatchObject({
      status: 400,
    });
  });
});
