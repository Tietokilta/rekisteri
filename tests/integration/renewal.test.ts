import assert from "node:assert";
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import { and, eq, inArray, sql } from "drizzle-orm";
import { createTestDatabase, stopTestDatabase, type TestDatabase } from "../utils/db";
import { runCommand, type RemoteUser } from "../utils/call-remote";
import * as table from "#lib/server/db/schema.js";
import type { MemberStatus } from "#lib/shared/enums.js";
import { findRenewedOrExemptMemberIds } from "#lib/server/renewal.js";

vi.mock("#lib/server/payment/index.js", () => ({ stripe: {} }));
vi.mock("#lib/server/emails/index.js", () => ({ sendMemberEmail: vi.fn() }));

// The board's §8 round on 7.12.2026: the 2025–26 period has ended and 2026–27 is running
const NOW = new Date("2026-12-07T10:00:00Z");

let testDb: TestDatabase;
let db: TestDatabase["db"];
let admin: RemoteUser;
let members: typeof import("../../src/routes/[locale=locale]/(app)/admin/members/data.remote");

// Membership periods by name, created once; the ids are this file's own
const periods = {
  varsinainen2024: crypto.randomUUID(),
  varsinainen2025: crypto.randomUUID(),
  varsinainen2026: crypto.randomUUID(),
  alumni2026: crypto.randomUUID(),
  // Honorary membership both ways it can be recorded: one open-ended period, or a yearly one
  honoraryForever: crypto.randomUUID(),
  honorary2025: crypto.randomUUID(),
};
type Period = keyof typeof periods;

/** Creates a holder with these member rows and returns the row ids in the same order */
async function holder(rows: [Period, MemberStatus][], as: "user" | "organization" = "user") {
  const id = crypto.randomUUID();
  if (as === "user") {
    await db.insert(table.user).values({ id, email: `${id}@example.com`, adminRole: "none" });
  }
  const values = rows.map(([period, status]) => ({
    id: crypto.randomUUID(),
    membershipId: periods[period],
    status,
    ...(as === "user" ? { userId: id } : { organizationName: `Yhdistys ${id}` }),
  }));
  await db.insert(table.member).values(values);
  return values.map((v) => v.id);
}

async function statuses(ids: string[]) {
  const rows = await db
    .select({ id: table.member.id, status: table.member.status })
    .from(table.member)
    .where(inArray(table.member.id, ids));
  return Object.fromEntries(rows.map((r) => [r.id, r.status]));
}

beforeAll(async () => {
  testDb = await createTestDatabase();
  db = testDb.db;
  const adminId = crypto.randomUUID();
  const [row] = await db
    .insert(table.user)
    .values({ id: adminId, email: `${adminId}@example.com`, adminRole: "admin" })
    .returning();
  assert(row);
  admin = row;

  const types = { varsinainen: crypto.randomUUID(), alumni: crypto.randomUUID(), honorary: crypto.randomUUID() };
  await db.insert(table.membershipType).values([
    { id: types.varsinainen, name: { fi: "Varsinainen jäsen", en: "Regular member" } },
    { id: types.alumni, name: { fi: "Alumnijäsen", en: "Alumni member" } },
    { id: types.honorary, name: { fi: "Kunniajäsen", en: "Honorary member" }, purchasable: false },
  ]);
  const period = (id: string, membershipTypeId: string, start: string, end: string) => ({
    id,
    membershipTypeId,
    startTime: new Date(start),
    endTime: new Date(end),
  });
  await db
    .insert(table.membership)
    .values([
      period(periods.varsinainen2024, types.varsinainen, "2024-08-01", "2025-07-31"),
      period(periods.varsinainen2025, types.varsinainen, "2025-08-01", "2026-07-31"),
      period(periods.varsinainen2026, types.varsinainen, "2026-08-01", "2027-07-31"),
      period(periods.alumni2026, types.alumni, "2026-08-01", "2027-07-31"),
      period(periods.honoraryForever, types.honorary, "2010-08-01", "2100-07-31"),
      period(periods.honorary2025, types.honorary, "2025-08-01", "2026-07-31"),
    ]);

  // The remote functions read the app's own DB module, so point it at this file's database first
  const { env } = await import("../../src/lib/server/env");
  Object.assign(env, { DATABASE_URL: testDb.connectionUri });
  members = await import("../../src/routes/[locale=locale]/(app)/admin/members/data.remote");
});

afterAll(async () => {
  await stopTestDatabase(testDb);
});

describe("findRenewedOrExemptMemberIds", () => {
  // The first row is the lapsed 2025–26 one the board would select
  it.for<{ name: string; rows: [Period, MemberStatus][]; as?: "user" | "organization"; skipped: boolean }>([
    { name: "a member who didn't renew", rows: [["varsinainen2025", "active"]], skipped: false },
    {
      name: "a member who renewed the same type",
      rows: [
        ["varsinainen2025", "active"],
        ["varsinainen2026", "active"],
      ],
      skipped: true,
    },
    {
      name: "a switch to Alumni awaiting approval",
      rows: [
        ["varsinainen2025", "active"],
        ["alumni2026", "awaiting_approval"],
      ],
      skipped: true,
    },
    {
      name: "a rejected renewal",
      rows: [
        ["varsinainen2025", "active"],
        ["varsinainen2026", "rejected"],
      ],
      skipped: false,
    },
    {
      name: "an unpaid checkout",
      rows: [
        ["varsinainen2025", "active"],
        ["varsinainen2026", "awaiting_payment"],
      ],
      skipped: false,
    },
    {
      // Any active row keeps someone a member, so the older row is resigned with the last one
      name: "an older active row when the later one also lapsed",
      rows: [
        ["varsinainen2024", "active"],
        ["varsinainen2025", "active"],
      ],
      skipped: false,
    },
    {
      name: "a former member who is now honorary",
      rows: [
        ["varsinainen2025", "active"],
        ["honoraryForever", "active"],
      ],
      skipped: true,
    },
    { name: "an honorary member recorded by year", rows: [["honorary2025", "active"]], skipped: true },
    {
      name: "an association that renewed",
      rows: [
        ["varsinainen2025", "active"],
        ["varsinainen2026", "active"],
      ],
      as: "organization",
      skipped: true,
    },
    {
      name: "an association that didn't renew",
      rows: [["varsinainen2025", "active"]],
      as: "organization",
      skipped: false,
    },
  ])("skips $name: $skipped", async ({ rows, as, skipped }) => {
    const [selected] = await holder(rows, as);
    assert(selected);

    const result = await findRenewedOrExemptMemberIds(db, [selected], NOW);

    expect(result.has(selected)).toBe(skipped);
  });
});

describe("bulkMarkMembersResigned", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  // The command reads the clock; Date alone is mocked, so postgres.js timers keep running
  const resign = (memberIds: string[]) => {
    vi.setSystemTime(NOW);
    return runCommand(members.bulkMarkMembersResigned, { memberIds, reason: "§8" }, admin);
  };

  it("skips renewers the client sends and records only the processed rows", async () => {
    const [lapsed] = await holder([["varsinainen2025", "active"]]);
    const [multiOld, multiLast] = await holder([
      ["varsinainen2024", "active"],
      ["varsinainen2025", "active"],
    ]);
    const [pendingEnded, pendingCheckout] = await holder([
      ["varsinainen2025", "active"],
      ["varsinainen2026", "awaiting_payment"],
    ]);
    const [renewed] = await holder([
      ["varsinainen2025", "active"],
      ["varsinainen2026", "active"],
    ]);
    const [switched] = await holder([
      ["varsinainen2025", "active"],
      ["alumni2026", "awaiting_approval"],
    ]);
    const [honorary] = await holder([
      ["varsinainen2025", "active"],
      ["honoraryForever", "active"],
    ]);
    // Resigned already, then renewed: skipped as resigned, not counted as renewed
    const [alreadyResigned] = await holder([
      ["varsinainen2025", "resigned"],
      ["varsinainen2026", "active"],
    ]);
    assert(lapsed && multiOld && multiLast && pendingEnded && pendingCheckout && renewed && switched && honorary);
    assert(alreadyResigned);
    const sent = [lapsed, multiOld, multiLast, pendingEnded, renewed, switched, honorary, alreadyResigned];
    const resigned = [lapsed, multiOld, multiLast, pendingEnded];

    const result = await resign(sent);

    expect(result).toMatchObject({ processedCount: 4, renewedCount: 3 });
    expect(await statuses([...sent, pendingCheckout])).toEqual({
      [lapsed]: "resigned",
      [multiOld]: "resigned",
      [multiLast]: "resigned",
      [pendingEnded]: "resigned",
      // The unpaid checkout isn't touched
      [pendingCheckout]: "awaiting_payment",
      [renewed]: "active",
      [switched]: "active",
      [honorary]: "active",
      [alreadyResigned]: "resigned",
    });

    const [entry] = await db
      .select()
      .from(table.auditLog)
      .where(
        and(
          eq(table.auditLog.action, "member.bulk_deem_resigned"),
          sql`${table.auditLog.metadata}::jsonb -> 'memberIds' ? ${lapsed}`,
        ),
      );
    expect(entry?.metadata).toMatchObject({
      memberIds: expect.toSatisfy((ids: string[]) => ids.toSorted().join(",") === resigned.toSorted().join(",")),
      requestedCount: sent.length,
      processedCount: 4,
      renewedCount: 3,
    });
  });

  it("refuses a request where everyone renewed", async () => {
    const [renewed] = await holder([
      ["varsinainen2025", "active"],
      ["varsinainen2026", "active"],
    ]);
    assert(renewed);

    await expect(resign([renewed])).rejects.toMatchObject({ status: 400 });
    expect(await statuses([renewed])).toEqual({ [renewed]: "active" });
  });
});
