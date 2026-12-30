import assert from "node:assert";
import * as fc from "fast-check";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { eq, sql } from "drizzle-orm";
import { createTestDatabase, stopTestDatabase, type TestDatabase } from "../utils/db";
import { runCommand, type RemoteUser } from "../utils/call-remote";
import * as table from "#lib/server/db/schema.js";
import type { MemberStatus } from "#lib/shared/enums.js";
import { MEMBER_DECISIONS, type MemberDecision } from "#lib/server/membership/decisions.js";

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
let admin: RemoteUser;
let members: typeof import("../../src/routes/[locale=locale]/(app)/admin/members/data.remote");
let webhook: typeof import("../../src/routes/api/webhook/stripe/+server");
let payments: typeof import("../../src/lib/server/payment/session");

beforeAll(async () => {
  testDb = await createTestDatabase();
  db = testDb.db;
  const [row] = await db
    .insert(table.user)
    .values({ id: "admin", email: "admin@example.com", adminRole: "admin" })
    .returning();
  assert(row);
  admin = row;

  // The app reads its own DB module, so point it at this file's database before importing it
  const { env } = await import("../../src/lib/server/env");
  Object.assign(env, { DATABASE_URL: testDb.connectionUri });
  members = await import("../../src/routes/[locale=locale]/(app)/admin/members/data.remote");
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

describe("status changes", () => {
  it("lets only one of two simultaneous decisions through", async () => {
    const { id } = await createMember("awaiting_approval");

    const results = await whileLocked<unknown>(id, 2, () => [
      runCommand(members.approveMember, { memberId: id }, admin),
      runCommand(members.rejectMember, { memberId: id }, admin),
    ]);

    expect(results.map((result) => result.status).toSorted()).toEqual(["fulfilled", "rejected"]);
    const loser = results.find((result) => result.status === "rejected");
    assert(loser?.status === "rejected");
    expect(loser.reason).toMatchObject({ status: 400, body: { message: expect.any(String) } });

    const finalStatus = await statusOf(id);
    const history = await historyOf(id);
    expect(history).toHaveLength(1);
    expect(history[0]?.action).toBe(finalStatus === "active" ? "member.approve" : "member.reject");
    expect(sendMemberEmail).toHaveBeenCalledTimes(finalStatus === "active" ? 1 : 0);
  });

  it("does not bulk approve someone whose status changed meanwhile", async () => {
    const { id } = await createMember("awaiting_approval");
    const { id: other } = await createMember("awaiting_approval");

    const [rejectResult, bulkResult] = await whileLocked<unknown>(id, 2, () => [
      runCommand(members.rejectMember, { memberId: id }, admin),
      runCommand(members.bulkApproveMembers, { memberIds: [id, other] }, admin),
    ]);

    const finalStatus = await statusOf(id);
    const rejectedWon = finalStatus === "rejected";
    expect(["rejected", "active"]).toContain(finalStatus);
    expect(await statusOf(other)).toBe("active");

    const bulkAudits = await db.query.auditLog.findMany({
      where: { action: "member.bulk_approve" },
    });
    const bulkAudit = bulkAudits.find((entry) => entry.targetId?.split(",").includes(other));
    const bulkTargetIds = bulkAudit?.targetId?.split(",") ?? [];

    const expectedRejected = {
      status: "rejected",
      reason: { status: 400, body: { message: expect.any(String) } },
    };
    expect(rejectResult).toMatchObject(rejectedWon ? { status: "fulfilled" } : expectedRejected);
    expect(bulkResult).toMatchObject({ status: "fulfilled", value: { processedCount: rejectedWon ? 1 : 2 } });
    expect(sendMemberEmail).toHaveBeenCalledTimes(rejectedWon ? 1 : 2);
    expect(bulkTargetIds.toSorted()).toEqual(rejectedWon ? [other] : [id, other].toSorted());
  });

  it("keeps the old status when its history cannot be written", async () => {
    const { id } = await createMember("active");
    const ghost = { ...admin, id: "no-such-user" };
    await expect(runCommand(members.resignMember, { memberId: id, reason: "test" }, ghost)).rejects.toMatchObject({
      cause: { code: "23503" },
    });
    expect(await statusOf(id)).toBe("active");
  });

  it("does not reactivate an application that was never decided", async () => {
    const { id } = await createMember("awaiting_payment");
    await expect(runCommand(members.reactivateMember, { memberId: id }, admin)).rejects.toMatchObject({
      status: 400,
    });
  });
});

/** The decision behind each history entry */
const DECISION_OF: Record<string, MemberDecision> = {
  "member.approve": "approve",
  "member.reject": "reject",
  "member.resign": "resign",
  "member.reactivate": "reactivate",
  "member.payment_received": "confirmPayment",
  "member.checkout_failed": "failCheckout",
  "member.auto_approve": "renewByPayment",
};

const step = fc.oneof(
  fc.record({ kind: fc.constantFrom("pay", "expire", "deliver"), pick: fc.nat(5), stripeDown: fc.boolean() }),
  fc.record({ kind: fc.constant("resume"), stripeDown: fc.boolean() }),
  fc.record({ kind: fc.constantFrom("approve", "reject", "resign", "reactivate") }),
);
type Step = typeof step extends fc.Arbitrary<infer T> ? T : never;

const EXPECTED_RESUME_ERRORS = new Set([
  "Member not found or not in awaiting_payment status",
  "Your payment is being processed. Your membership will be activated shortly.",
  "Member is no longer awaiting payment",
  "Stripe is unavailable",
]);

const ADMIN_AUDIT_ACTION = {
  approve: "member.approve",
  reject: "member.reject",
  resign: "member.resign",
  reactivate: "member.reactivate",
} as const;

describe("random histories", () => {
  it("never lose a payment, skip history or break the rules", async () => {
    // Each inner list runs at the same time
    const histories = fc.array(fc.array(step, { minLength: 1, maxLength: 3 }), { minLength: 1, maxLength: 8 });
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});

    try {
      await fc.assert(
        fc.property(histories, async (history) => {
          const { id } = await createMember("awaiting_payment");
          const reported = vi.spyOn(console, "error").mockClear();
          const mine = () => [...checkouts.values()].filter((checkout) => checkout.memberId === id);
          const events: { checkout: FakeCheckout; type: string; id: string; handled: boolean }[] = [];
          const adminSuccesses = new Map<string, number>();
          const send = async (event: (typeof events)[number]) => {
            const { status } = await deliver(event.checkout, event.type, event.id);
            if (status === 200) event.handled = true;
            return status;
          };

          const run = async (action: Step) => {
            if (action.kind === "pay" || action.kind === "expire") {
              const open = mine().filter((checkout) => checkout.status === "open");
              const checkout = open[action.pick % open.length];
              if (!checkout) return;
              if (action.kind === "pay") pay(checkout);
              else checkout.status = "expired";
              const type = action.kind === "pay" ? "checkout.session.completed" : "checkout.session.expired";
              events.push({ checkout, type, id: crypto.randomUUID(), handled: false });
            } else if (action.kind === "deliver") {
              // Any earlier event, so also out of order and repeated
              const event = events[action.pick % events.length];
              if (event) await send(event);
            } else if (action.kind === "resume") {
              // Refused unless still awaiting payment (or while Stripe is simulated down)
              await payments.resumeOrCreateSession(id, "fi").catch((err: unknown) => {
                if (!(err instanceof Error) || !EXPECTED_RESUME_ERRORS.has(err.message)) throw err;
              });
            } else {
              const decide = {
                approve: () => runCommand(members.approveMember, { memberId: id }, admin),
                reject: () => runCommand(members.rejectMember, { memberId: id }, admin),
                resign: () => runCommand(members.resignMember, { memberId: id }, admin),
                reactivate: () => runCommand(members.reactivateMember, { memberId: id }, admin),
              }[action.kind];
              const auditAction = ADMIN_AUDIT_ACTION[action.kind];
              try {
                await decide();
                adminSuccesses.set(auditAction, (adminSuccesses.get(auditAction) ?? 0) + 1);
              } catch (err: unknown) {
                // Refusing a decision is fine, crashing isn't
                if ((err as { status?: number }).status !== 400) throw err;
              }
            }
          };

          for (const group of history) {
            stripeDown.value = group.some((action) => "stripeDown" in action && action.stripeDown);
            await Promise.all(group.map(run));
          }
          stripeDown.value = false;
          const drainStatuses: number[] = [];
          for (const event of events.filter((e) => !e.handled)) {
            drainStatuses.push(await send(event));
          }
          expect(drainStatuses.every((status) => status === 200)).toBe(true);

          const paid = mine().filter((checkout) => checkout.payment_status === "paid");
          const [member] = await db.select().from(table.member).where(eq(table.member.id, id));
          assert(member);
          expect(paid.length > 0 && member.status === "awaiting_payment").toBe(false);
          // Walking the history from the start must end at the current status, using allowed changes only
          const entries = await historyOf(id);
          for (const checkout of paid) {
            const isRecorded = entries.some(
              ({ action, metadata }) =>
                action === "member.payment_received" &&
                (metadata as { stripeSessionId?: string }).stripeSessionId === checkout.id,
            );
            const isReported = reported.mock.calls.some(([message]) => String(message).includes(checkout.id));
            expect(isRecorded || isReported).toBe(true);
          }
          for (const auditAction of Object.values(ADMIN_AUDIT_ACTION)) {
            const recordedCount = entries.filter((entry) => entry.action === auditAction).length;
            expect(recordedCount).toBe(adminSuccesses.get(auditAction) ?? 0);
          }
          const visits = new Map<string, number>([["awaiting_payment", 1]]);
          const add = (status: string, by: number) => visits.set(status, (visits.get(status) ?? 0) + by);
          for (const entry of entries) {
            const decision = DECISION_OF[entry.action];
            assert(decision, `Unexpected history entry ${entry.action}`);
            const { from, to } = MEMBER_DECISIONS[decision];
            const previous = (entry.metadata as { previousStatus?: MemberStatus }).previousStatus ?? "awaiting_payment";
            expect(from).toContain(previous);
            add(previous, -1);
            add(to, 1);
          }
          expect([...visits].filter(([, count]) => count !== 0)).toEqual([[member.status, 1]]);

          const replayStatuses: number[] = [];
          for (const event of events) replayStatuses.push(await send(event));
          expect(replayStatuses.every((status) => status === 200)).toBe(true);
          expect(await statusOf(id)).toBe(member.status);
          expect(await historyOf(id)).toHaveLength(entries.length);
        }),
        { numRuns: 150 },
      );
    } finally {
      logSpy.mockRestore();
      warnSpy.mockRestore();
    }
  }, 60_000);
});
