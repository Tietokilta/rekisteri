import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { createTestDatabase, stopTestDatabase, type TestDatabase } from "../utils/db";
import * as table from "#lib/server/db/schema.js";
import { MEMBER_STATUS_VALUES, type MemberStatus } from "#lib/shared/enums.js";
import { decideMembers, type MemberDecision } from "#lib/server/membership/decisions.js";

/** The status each decision leads to. Every other pair must be refused. */
const EXPECTED: Record<MemberDecision, Partial<Record<MemberStatus, MemberStatus>>> = {
  approve: { awaiting_payment: "active", awaiting_approval: "active" },
  reject: { awaiting_payment: "rejected", awaiting_approval: "rejected" },
  resign: { active: "resigned" },
  reactivate: { resigned: "active", rejected: "active" },
  confirmPayment: { awaiting_payment: "awaiting_approval" },
  renewByPayment: { awaiting_payment: "active" },
  failCheckout: { awaiting_payment: "rejected" },
};
const cases = (Object.keys(EXPECTED) as MemberDecision[]).flatMap((decision) =>
  MEMBER_STATUS_VALUES.map((from) => ({ decision, from, to: EXPECTED[decision][from] ?? null })),
);

let testDb: TestDatabase;

beforeAll(async () => {
  testDb = await createTestDatabase();
  await testDb.db.insert(table.membershipType).values({ id: "type", name: { fi: "Testityppi", en: "Test type" } });
  await testDb.db.insert(table.membership).values({
    id: "membership",
    membershipTypeId: "type",
    startTime: new Date("2025-01-01"),
    endTime: new Date("2025-12-31"),
  });
});

afterAll(async () => {
  await stopTestDatabase(testDb);
});

describe("decideMembers", () => {
  it.each(cases)("$decision from $from leads to $to", async ({ decision, from, to }) => {
    const id = crypto.randomUUID();
    await testDb.db.insert(table.user).values({ id, email: `${id}@example.com` });
    await testDb.db.insert(table.member).values({ id, userId: id, membershipId: "membership", status: from });

    const { found, changed } = await testDb.db.transaction((tx) => decideMembers(tx, [id, "unknown"], decision));

    expect(found).toHaveLength(1);
    expect(changed.map((member) => member.status)).toEqual(to === null ? [] : [from]);
    const [row] = await testDb.db.select().from(table.member).where(eq(table.member.id, id));
    expect(row?.status).toBe(to ?? from);
  });
});
