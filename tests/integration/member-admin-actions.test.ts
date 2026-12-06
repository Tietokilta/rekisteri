import assert from "node:assert";
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import { and, eq, inArray } from "drizzle-orm";
import { createTestDatabase, stopTestDatabase, type TestDatabase } from "../utils/db";
import { runCommand, type RemoteUser } from "../utils/call-remote";
import * as table from "#lib/server/db/schema.js";
import type { MemberStatus } from "#lib/shared/enums.js";
import { getLL } from "#lib/server/i18n.js";

// Prices the fake Stripe knows: id -> amount and currency
const { prices, sendMemberEmail } = vi.hoisted(() => ({
  prices: new Map<string, { unit_amount: number | null; currency: string }>(),
  sendMemberEmail: vi.fn(async (_: { recipientEmail: string; emailType: string }) => {}),
}));
vi.mock("#lib/server/payment/index.js", () => ({
  stripe: {
    prices: {
      retrieve: async (id: string) => {
        const price = prices.get(id);
        if (!price) throw new Error(`No such price: ${id}`);
        return price;
      },
    },
  },
}));

vi.mock("#lib/server/emails/index.js", () => ({ sendMemberEmail }));

const LL = getLL("fi");
const period = { startTime: new Date("2025-08-01"), endTime: new Date("2026-07-31") };

let testDb: TestDatabase;
let db: TestDatabase["db"];
let admin: RemoteUser;
let members: typeof import("../../src/routes/[locale=locale]/(app)/admin/members/data.remote");

async function createMembership(values: { stripePriceId: string | null; startTime?: Date; endTime?: Date }) {
  const id = crypto.randomUUID();
  // A type of its own, as each type has only one period per start date
  await db.insert(table.membershipType).values({ id: `type-${id}`, name: { fi: "Testi", en: "Test" } });
  await db.insert(table.membership).values({
    id,
    membershipTypeId: `type-${id}`,
    requiresStudentVerification: false,
    ...period,
    ...values,
  });
  return id;
}

async function createMember(membershipId: string, status: MemberStatus = "awaiting_approval", userId?: string) {
  const ownerId = userId ?? crypto.randomUUID();
  if (!userId) {
    await db
      .insert(table.user)
      .values({ id: ownerId, email: `${ownerId}@example.com`, adminRole: "none", firstNames: "Testi" });
  }
  const id = crypto.randomUUID();
  await db.insert(table.member).values({ id, userId: ownerId, membershipId, status });
  return { id, userId: ownerId };
}

async function memberRow(id: string) {
  const [row] = await db.select().from(table.member).where(eq(table.member.id, id));
  return row;
}

beforeAll(async () => {
  testDb = await createTestDatabase();
  db = testDb.db;
  const id = crypto.randomUUID();
  const [row] = await db
    .insert(table.user)
    .values({ id, email: `${id}@example.com`, adminRole: "admin" })
    .returning();
  assert(row);
  admin = row;

  // The remote functions read the app's own DB module, so point it at this file's database first
  const { env } = await import("../../src/lib/server/env");
  Object.assign(env, { DATABASE_URL: testDb.connectionUri });
  members = await import("../../src/routes/[locale=locale]/(app)/admin/members/data.remote");
});

afterAll(async () => {
  await stopTestDatabase(testDb);
});

describe("changeMemberType", () => {
  const change = (memberId: string, targetMembershipId: string) =>
    runCommand(members.changeMemberType, { memberId, targetMembershipId }, admin);

  it("moves the member to the other type of the same period and records the correction", async () => {
    const source = await createMembership({ stripePriceId: "price_same" });
    const target = await createMembership({ stripePriceId: "price_same" });
    const member = await createMember(source);

    await change(member.id, target);

    expect((await memberRow(member.id))?.membershipId).toBe(target);
    const [audit] = await db
      .select()
      .from(table.auditLog)
      .where(and(eq(table.auditLog.action, "member.type_change"), eq(table.auditLog.targetId, member.id)));
    expect(audit).toMatchObject({
      userId: admin.id,
      targetType: "member",
      metadata: {
        changeKind: "purchase_correction",
        previousMembershipId: source,
        previousMembershipTypeId: `type-${source}`,
        previousStripePriceId: "price_same",
        targetMembershipId: target,
        targetMembershipTypeId: `type-${target}`,
        targetStripePriceId: "price_same",
        periodStart: period.startTime.toISOString(),
        periodEnd: period.endTime.toISOString(),
        previousStatus: "awaiting_approval",
      },
    });
  });

  it("accepts different Stripe prices with the same amount and currency", async () => {
    prices.set("price_a", { unit_amount: 2000, currency: "eur" });
    prices.set("price_b", { unit_amount: 2000, currency: "eur" });
    const member = await createMember(await createMembership({ stripePriceId: "price_a" }), "active");
    const target = await createMembership({ stripePriceId: "price_b" });

    await change(member.id, target);

    expect((await memberRow(member.id))?.membershipId).toBe(target);
  });

  type Refusal = { name: string; status: number; message: string; arrange: () => Promise<[string, string]> };
  const refusals: Refusal[] = [
    {
      name: "a resigned member",
      status: 400,
      message: LL.admin.members.cannotChangeMembershipTypeFromStatus(),
      arrange: async () => {
        const member = await createMember(await createMembership({ stripePriceId: "p" }), "resigned");
        return [member.id, await createMembership({ stripePriceId: "p" })];
      },
    },
    {
      name: "a period with other dates",
      status: 400,
      message: LL.admin.members.membershipTypeChangePeriodMismatch(),
      arrange: async () => {
        const member = await createMember(await createMembership({ stripePriceId: "p" }));
        const later = { startTime: new Date("2026-08-01"), endTime: new Date("2027-07-31") };
        return [member.id, await createMembership({ stripePriceId: "p", ...later })];
      },
    },
    {
      name: "the same type",
      status: 400,
      message: LL.admin.members.membershipTypeUnchanged(),
      arrange: async () => {
        const source = await createMembership({ stripePriceId: "p" });
        return [(await createMember(source)).id, source];
      },
    },
    {
      name: "a period without a price",
      status: 400,
      message: LL.admin.members.membershipTypeChangeRequiresStripePrice(),
      arrange: async () => {
        const member = await createMember(await createMembership({ stripePriceId: "p" }));
        return [member.id, await createMembership({ stripePriceId: null })];
      },
    },
    {
      name: "a different price",
      status: 400,
      message: LL.admin.members.membershipTypeChangePriceMismatch(),
      arrange: async () => {
        prices.set("price_cheap", { unit_amount: 1000, currency: "eur" });
        prices.set("price_dear", { unit_amount: 3000, currency: "eur" });
        const member = await createMember(await createMembership({ stripePriceId: "price_cheap" }));
        return [member.id, await createMembership({ stripePriceId: "price_dear" })];
      },
    },
    {
      name: "a price Stripe can't find",
      status: 502,
      message: LL.admin.members.membershipTypeChangePriceCheckFailed(),
      arrange: async () => {
        const member = await createMember(await createMembership({ stripePriceId: "price_missing_a" }));
        return [member.id, await createMembership({ stripePriceId: "price_missing_b" })];
      },
    },
    {
      name: "a period the user already has",
      status: 400,
      message: LL.admin.members.duplicateMembership(),
      arrange: async () => {
        const target = await createMembership({ stripePriceId: "p" });
        const member = await createMember(await createMembership({ stripePriceId: "p" }));
        await createMember(target, "rejected", member.userId);
        return [member.id, target];
      },
    },
  ];

  it.for(refusals)("refuses $name", async ({ status, message, arrange }) => {
    const [memberId, targetMembershipId] = await arrange();
    const before = await memberRow(memberId);

    await expect(change(memberId, targetMembershipId)).rejects.toMatchObject({ status, body: { message } });

    expect(await memberRow(memberId)).toEqual(before);
  });
});

describe("bulkApproveMembers", () => {
  beforeEach(() => {
    sendMemberEmail.mockClear();
  });

  it("approves only applications, records it and emails each approved member", async () => {
    const membershipId = await createMembership({ stripePriceId: "p" });
    const awaitingApproval = await createMember(membershipId, "awaiting_approval");
    const awaitingPayment = await createMember(membershipId, "awaiting_payment");
    const active = await createMember(membershipId, "active");
    const resigned = await createMember(membershipId, "resigned");
    const ids = [awaitingApproval.id, awaitingPayment.id, active.id, resigned.id];

    const result = await runCommand(members.bulkApproveMembers, { memberIds: ids }, admin);

    expect(result.processedCount).toBe(2);
    const rows = await db.select().from(table.member).where(inArray(table.member.id, ids));
    expect(Object.fromEntries(rows.map((r) => [r.id, r.status]))).toEqual({
      [awaitingApproval.id]: "active",
      [awaitingPayment.id]: "active",
      [active.id]: "active",
      [resigned.id]: "resigned",
    });
    const audits = await db.select().from(table.auditLog).where(eq(table.auditLog.action, "member.bulk_approve"));
    expect(audits).toMatchObject([{ userId: admin.id, metadata: { requestedCount: 4, processedCount: 2 } }]);
    expect(sendMemberEmail.mock.calls.map(([email]) => email.recipientEmail).toSorted()).toEqual(
      [`${awaitingApproval.userId}@example.com`, `${awaitingPayment.userId}@example.com`].toSorted(),
    );
    expect(sendMemberEmail.mock.calls.every(([email]) => email.emailType === "membership_approved")).toBe(true);
  });

  it("refuses when none of the members is awaiting approval or payment", async () => {
    const membershipId = await createMembership({ stripePriceId: "p" });
    const resigned = await createMember(membershipId, "resigned");

    await expect(runCommand(members.bulkApproveMembers, { memberIds: [resigned.id] }, admin)).rejects.toMatchObject({
      status: 400,
      body: { message: LL.admin.members.noMembersAwaitingApproval() },
    });

    expect((await memberRow(resigned.id))?.status).toBe("resigned");
    expect(sendMemberEmail).not.toHaveBeenCalled();
  });
});
