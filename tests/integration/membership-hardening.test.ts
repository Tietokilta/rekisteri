import assert from "node:assert";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { eq, sql } from "drizzle-orm";
import { createTestDatabase, stopTestDatabase, type TestDatabase } from "../utils/db";
import * as table from "#lib/server/db/schema.js";
import type { MemberStatus } from "#lib/shared/enums.js";

type FakeCheckout = { id: string; payment_status: "paid" | "unpaid"; status: string; memberId: string };

const { checkouts, sendMemberEmail, stripeDown, onCheckoutCreate } = vi.hoisted(() => ({
  checkouts: new Map<string, FakeCheckout>(),
  sendMemberEmail: vi.fn(async (_: { recipientEmail: string; emailType: string }) => {}),
  stripeDown: { value: false },
  onCheckoutCreate: { run: async (_memberId: string) => {} },
}));

vi.mock("#lib/server/emails/index.js", () => ({ sendMemberEmail }));
vi.mock("#lib/server/payment/index.js", () => {
  const asSession = (checkout: FakeCheckout) => ({
    ...checkout,
    url: `https://stripe.test/${checkout.id}`,
    amount_total: 1000,
    currency: "eur",
    metadata: { memberId: checkout.memberId },
  });
  return {
    stripe: {
      customers: { create: async () => ({ id: `cus_${crypto.randomUUID()}` }) },
      webhooks: { constructEvent: (body: string) => JSON.parse(body) },
      checkout: {
        sessions: {
          create: async ({ metadata }: { metadata: { memberId: string } }) => {
            const checkout: FakeCheckout = {
              id: `cs_${crypto.randomUUID()}`,
              payment_status: "unpaid",
              status: "open",
              memberId: metadata.memberId,
            };
            checkouts.set(checkout.id, checkout);
            await onCheckoutCreate.run(checkout.memberId);
            return asSession(checkout);
          },
          retrieve: async (id: string) => {
            if (stripeDown.value) throw new Error("Stripe is unavailable");
            const checkout = checkouts.get(id);
            if (!checkout) throw new Error(`No such checkout: ${id}`);
            return asSession(checkout);
          },
        },
      },
    },
  };
});

let testDb: TestDatabase;
let db: TestDatabase["db"];
let webhook: typeof import("../../src/routes/api/webhook/stripe/+server");
let payments: typeof import("../../src/lib/server/payment/session");

beforeAll(async () => {
  testDb = await createTestDatabase();
  db = testDb.db;

  // The app reads its own DB module, so point it at this file's database before importing it
  const { env } = await import("../../src/lib/server/env");
  Object.assign(env, { DATABASE_URL: testDb.connectionUri });
  webhook = await import("../../src/routes/api/webhook/stripe/+server");
  payments = await import("../../src/lib/server/payment/session");
});

afterAll(async () => {
  await stopTestDatabase(testDb);
});

beforeEach(() => {
  stripeDown.value = false;
  onCheckoutCreate.run = async () => {};
  sendMemberEmail.mockClear();
  vi.spyOn(console, "error").mockImplementation(() => {});
});

async function createPeriod() {
  const id = crypto.randomUUID();
  await db.insert(table.membershipType).values({ id, name: { fi: "Testi", en: "Test" }, purchasable: true });
  await db.insert(table.membership).values({
    id,
    membershipTypeId: id,
    stripePriceId: `price_${id}`,
    startTime: new Date("2026-08-01"),
    endTime: new Date("2099-07-31"),
  });
  return id;
}

async function createMember(status: MemberStatus) {
  const membershipId = await createPeriod();
  const id = crypto.randomUUID();
  const checkout: FakeCheckout = { id: `cs_${id}`, payment_status: "unpaid", status: "open", memberId: id };
  checkouts.set(checkout.id, checkout);
  await db.insert(table.user).values({ id, email: `${id}@example.com` });
  await db.insert(table.member).values({ id, userId: id, membershipId, status, stripeSessionId: checkout.id });
  return { id, checkout };
}

async function statusOf(id: string) {
  const [row] = await db.select().from(table.member).where(eq(table.member.id, id));
  assert(row);
  return row.status;
}

const historyOf = (id: string) => db.select().from(table.auditLog).where(eq(table.auditLog.targetId, id));

function deliver(checkout: FakeCheckout, type: string, eventId: string = crypto.randomUUID()) {
  const request = new Request("http://localhost/api/webhook/stripe", {
    method: "POST",
    headers: { "stripe-signature": "test" },
    body: JSON.stringify({ id: eventId, type, data: { object: { id: checkout.id } } }),
  });
  return webhook.POST({ request } as Parameters<typeof webhook.POST>[0]);
}

function pay(checkout: FakeCheckout) {
  Object.assign(checkout, { payment_status: "paid", status: "complete" });
}

/** Holds the member's row until `count` other connections wait for it, so their work truly overlaps. */
async function whileLocked<T>(memberId: string, count: number, start: () => Promise<T>[]) {
  let running: Promise<PromiseSettledResult<T>[]> | undefined;
  await db.transaction(async (tx) => {
    await tx.select().from(table.member).where(eq(table.member.id, memberId)).for("update");
    running = Promise.allSettled(start());
    await vi.waitFor(async () => {
      const [row] = await db.execute<{ waiting: number }>(
        sql`SELECT count(*)::int AS waiting FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'`,
      );
      expect(row?.waiting).toBe(count);
    });
  });
  assert(running);
  return running;
}

describe("Stripe webhook", () => {
  it("asks Stripe to retry when processing fails, and handles the retry", async () => {
    const { id, checkout } = await createMember("awaiting_payment");
    pay(checkout);
    stripeDown.value = true;
    expect((await deliver(checkout, "checkout.session.completed", "evt_retry")).status).toBe(500);
    expect(await statusOf(id)).toBe("awaiting_payment");

    stripeDown.value = false;
    expect((await deliver(checkout, "checkout.session.completed", "evt_retry")).status).toBe(200);
    expect(await statusOf(id)).toBe("awaiting_approval");
  });

  it("handles simultaneous copies of a payment event once", async () => {
    const { id, checkout } = await createMember("awaiting_payment");
    pay(checkout);

    const results = await whileLocked(id, 2, () => [
      deliver(checkout, "checkout.session.completed"),
      deliver(checkout, "checkout.session.completed"),
    ]);

    expect(results.map((result) => result.status === "fulfilled" && result.value.status)).toEqual([200, 200]);
    expect(await statusOf(id)).toBe("awaiting_approval");
    expect(await historyOf(id)).toHaveLength(1);
    expect(sendMemberEmail).toHaveBeenCalledTimes(1);
    expect(console.error).not.toHaveBeenCalledWith(expect.stringContaining(`${checkout.id} may need a refund`));
  });

  it("reports a late payment for the same checkout that previously failed", async () => {
    const { id, checkout } = await createMember("awaiting_payment");
    await deliver(checkout, "checkout.session.async_payment_failed");
    expect(await statusOf(id)).toBe("rejected");
    expect(await historyOf(id)).toMatchObject([
      { action: "member.checkout_failed", metadata: { stripeSessionId: checkout.id } },
    ]);

    pay(checkout);
    expect((await deliver(checkout, "checkout.session.completed")).status).toBe(200);
    expect(await statusOf(id)).toBe("rejected");
    expect(console.error).toHaveBeenCalledWith(expect.stringContaining(`${checkout.id} may need a refund`));
  });

  it("reports an online payment that arrives after a cash approval", async () => {
    const { id, checkout } = await createMember("active");
    pay(checkout);
    await deliver(checkout, "checkout.session.completed");
    expect(await statusOf(id)).toBe("active");
    expect(console.error).toHaveBeenCalledWith(expect.stringContaining(checkout.id));
  });

  it("rejects the application when its latest checkout expires", async () => {
    const { id, checkout } = await createMember("awaiting_payment");
    checkout.status = "expired";
    await deliver(checkout, "checkout.session.expired");
    expect(await statusOf(id)).toBe("rejected");
  });

  it("ignores the expiry of a checkout that a newer one has replaced", async () => {
    const { id, checkout: old } = await createMember("awaiting_payment");
    old.status = "expired";
    await payments.resumeOrCreateSession(id, "fi");
    const replacement = [...checkouts.values()].find((c) => c.memberId === id && c.id !== old.id);
    assert(replacement);

    await deliver(old, "checkout.session.expired");
    expect(await statusOf(id)).toBe("awaiting_payment");

    pay(replacement);
    await deliver(replacement, "checkout.session.completed");
    expect(await statusOf(id)).toBe("awaiting_approval");
  });

  it("does not hand out a new checkout if the application was rejected meanwhile", async () => {
    const { id, checkout } = await createMember("awaiting_payment");
    checkout.status = "expired";
    onCheckoutCreate.run = async (memberId) => {
      await db.update(table.member).set({ status: "rejected" }).where(eq(table.member.id, memberId));
    };
    await expect(payments.resumeOrCreateSession(id, "fi")).rejects.toThrow("no longer awaiting payment");
  });
});
