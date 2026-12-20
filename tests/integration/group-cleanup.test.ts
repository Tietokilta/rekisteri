import { afterAll, beforeAll, expect, it } from "vitest";
import { env } from "#lib/server/env.js";
import { auditLog, groupAssignment, user, userGroup } from "#lib/server/db/schema.js";
import { createTestDatabase, stopTestDatabase, type TestDatabase } from "../utils/db";

let testDb: TestDatabase;
const old = new Date("2000-01-01");

beforeAll(async () => {
  testDb = await createTestDatabase();
  Object.assign(env, { DATABASE_URL: testDb.connectionUri });
});

afterAll(async () => {
  if (testDb) await stopTestDatabase(testDb);
});

it("cleans up inactive accounts together without affecting another user's group assignments", async () => {
  const { cleanupInactiveUsers } = await import("#lib/server/db/cleanup.js");
  const { db } = testDb;
  await db.insert(user).values([
    { id: "inactive", email: "inactive@example.com", lastActiveAt: old },
    { id: "plain", email: "plain@example.com", createdAt: old },
    { id: "active", email: "active@example.com" },
  ]);
  await db.insert(userGroup).values({ id: "board", slug: "board", displayName: "Board" });
  await db.insert(groupAssignment).values([
    { id: "past", userId: "inactive", groupId: "board" },
    { id: "kept", userId: "active", groupId: "board" },
  ]);

  await cleanupInactiveUsers();

  expect(await db.select({ id: user.id }).from(user)).toEqual([{ id: "active" }]);
  expect(await db.select({ id: groupAssignment.id }).from(groupAssignment)).toEqual([{ id: "kept" }]);
});

it("keeps group and sign-in requirement changes for three years", async () => {
  const { cleanupOldAuditLogs } = await import("#lib/server/db/cleanup.js");
  const { db } = testDb;
  const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000);
  await db.insert(auditLog).values([
    { id: "group", action: "group.create", createdAt: old },
    { id: "assignment", action: "group_assignment.create", createdAt: old },
    { id: "inclusion", action: "group_inclusion.create", createdAt: daysAgo(1094) },
    { id: "unlink", action: "group_inclusion.delete", createdAt: daysAgo(1096) },
    { id: "expired", action: "group.sign_in", createdAt: daysAgo(1096) },
    { id: "requirement", action: "group.sign_in", createdAt: daysAgo(1094) },
    { id: "client", action: "oidc_client.update", createdAt: daysAgo(181) },
    { id: "recent", action: "group_assignment.delete" },
  ]);

  await cleanupOldAuditLogs();

  const remaining = await db.select({ id: auditLog.id }).from(auditLog).orderBy(auditLog.id);
  expect(remaining).toEqual([{ id: "inclusion" }, { id: "recent" }, { id: "requirement" }]);
});
