import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { eq } from "drizzle-orm";
import { createTestDatabase, stopTestDatabase, type TestDatabase } from "../utils/db";
import * as table from "#lib/server/db/schema.js";
import { createAuditLog } from "#lib/server/audit.js";

vi.mock("$app/env", () => ({ dev: false, building: false, browser: false, version: "test" }));

/**
 * Board decisions such as the bulk "deemed resigned" round rely on their audit entry
 * as the durable record, so an audit write inside a transaction must commit or roll back with it.
 */
describe("createAuditLog inside a transaction", () => {
  let testDb: TestDatabase;

  beforeAll(async () => {
    testDb = await createTestDatabase();
    await testDb.db.insert(table.user).values({ id: "audit-user", email: "audit-user@example.com" });
    await testDb.db.insert(table.membershipType).values({ id: "audit-type", name: { fi: "Jäsen", en: "Member" } });
    await testDb.db.insert(table.membership).values({
      id: "audit-membership",
      membershipTypeId: "audit-type",
      startTime: new Date("2025-08-01"),
      endTime: new Date("2026-07-31"),
    });
  });

  afterAll(async () => {
    if (testDb) await stopTestDatabase(testDb);
  });

  async function insertActiveMember(id: string) {
    await testDb.db
      .insert(table.member)
      .values({ id, userId: "audit-user", membershipId: "audit-membership", status: "active" });
  }

  async function statusOf(id: string) {
    const [row] = await testDb.db
      .select({ status: table.member.status })
      .from(table.member)
      .where(eq(table.member.id, id));
    return row?.status;
  }

  it("commits the audit entry with the status change", async () => {
    await insertActiveMember("audit-member-ok");

    const auditId = await testDb.db.transaction(async (tx) => {
      await tx.update(table.member).set({ status: "resigned" }).where(eq(table.member.id, "audit-member-ok"));
      return await createAuditLog(
        { userId: "audit-user", action: "member.bulk_deem_resigned", targetId: "audit-member-ok" },
        tx,
      );
    });

    expect(await statusOf("audit-member-ok")).toBe("resigned");
    const [entry] = await testDb.db.select().from(table.auditLog).where(eq(table.auditLog.id, auditId));
    expect(entry?.action).toBe("member.bulk_deem_resigned");
  });

  it("rolls back the status change when the audit entry fails", async () => {
    await insertActiveMember("audit-member-fail");

    // A user id that doesn't exist violates audit_log's foreign key
    let auditError: unknown;
    await expect(
      testDb.db.transaction(async (tx) => {
        await tx.update(table.member).set({ status: "resigned" }).where(eq(table.member.id, "audit-member-fail"));
        try {
          await createAuditLog({ userId: "missing-user", action: "member.bulk_deem_resigned" }, tx);
        } catch (error) {
          auditError = error;
          throw error;
        }
      }),
    ).rejects.toMatchObject({ cause: { constraint_name: "audit_log_user_id_user_id_fk" } });

    // createAuditLog itself must surface the failure, not swallow it
    expect(auditError).toBeDefined();

    expect(await statusOf("audit-member-fail")).toBe("active");
  });
});
