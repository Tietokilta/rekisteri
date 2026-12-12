import assert from "node:assert";
import { afterAll, beforeAll, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { createTestDatabase, stopTestDatabase, type TestDatabase } from "../utils/db";
import { fakeRequestEvent } from "../utils/request-event";
import { auditLog, groupAssignment, user, userGroup, type User } from "#lib/server/db/schema.js";
import { assignGroup, createGroup, effectiveGroups, updateGroup, updateGroupAssignment } from "#lib/server/groups.js";

let testDb: TestDatabase;
let db: TestDatabase["db"];
let admin: User;

async function createUser(adminRole: User["adminRole"] = "none") {
  const id = crypto.randomUUID();
  const [account] = await db
    .insert(user)
    .values({ id, email: `${id}@example.com`, adminRole })
    .returning();
  assert(account);
  return account;
}

function request(actor = admin) {
  const session = {
    id: crypto.randomUUID(),
    userId: actor.id,
    createdAt: new Date(),
    expiresAt: new Date(Date.now() + 60_000),
  };
  return fakeRequestEvent({ locals: { user: actor, session } }).event;
}

beforeAll(async () => {
  testDb = await createTestDatabase();
  db = testDb.db;
  admin = await createUser("admin");
});

afterAll(async () => {
  if (testDb) await stopTestDatabase(testDb);
});

it.for(["Upper", ".leading", "a..b", "two words", ""])("rejects malformed slug '%s'", async (slug) => {
  await expect(createGroup(db, request(), { slug, displayName: "Example" })).rejects.toMatchObject({
    cause: { constraint_name: "user_group_slug_format" },
  });
});

it("reserves the slug through edits and archival, and audits each change", async () => {
  const event = request();
  const slug = "hallinto";
  const id = await createGroup(db, event, { slug, displayName: "Original" });
  expect(id).toMatch(/^[a-f0-9-]{36}$/);
  await updateGroup(db, event, id, { displayName: "New", description: "Details" });
  await expect(db.update(userGroup).set({ slug: "replacement" }).where(eq(userGroup.id, id))).rejects.toMatchObject({
    cause: { constraint_name: "user_group_slug_immutable" },
  });
  await updateGroup(db, event, id, { archived: true });
  await expect(createGroup(db, event, { slug, displayName: "Duplicate" })).rejects.toMatchObject({
    cause: { constraint_name: "user_group_slug_key" },
  });
  await expect(assignGroup(db, event, { groupId: id, userId: admin.id })).rejects.toMatchObject({ status: 404 });
  await updateGroup(db, event, id, { archived: false });
  expect(await db.query.userGroup.findFirst({ where: { id } })).toMatchObject({
    slug,
    displayName: "New",
    description: "Details",
    archivedAt: null,
  });
  const entries = await db.select().from(auditLog).where(eq(auditLog.targetId, id));
  expect(entries.map((entry) => entry.action).toSorted()).toEqual([
    "group.archive",
    "group.create",
    "group.restore",
    "group.update",
  ]);
  expect(entries.find((entry) => entry.action === "group.update")).toMatchObject({
    userId: admin.id,
    metadata: { before: { displayName: "Original" }, after: { displayName: "New" } },
  });
});

it("deduplicates overlapping terms without guild membership and restores only effective grants", async () => {
  const { id: userId } = await createUser();
  const event = request();
  const slug = "hallinto.2026";
  const groupId = await createGroup(db, event, { slug, displayName: "Example" });
  const active = [{ id: groupId, slug }];
  const grants = (instant: string) => effectiveGroups(db, userId, new Date(instant));
  const term = { userId, groupId, startDate: "2026-03-29", endDate: "2026-03-29" };
  await assignGroup(db, event, term);
  await assignGroup(db, event, term);
  expect(await effectiveGroups(db, admin.id, new Date("2026-03-29T12:00Z"))).toEqual([]);
  // Helsinki's spring clock change makes this a 23-hour day.
  expect(await grants("2026-03-28T21:59:59.999Z")).toEqual([]);
  expect(await grants("2026-03-28T22:00:00Z")).toEqual(active);
  expect(await grants("2026-03-29T20:59:59.999Z")).toEqual(active);
  expect(await grants("2026-03-29T21:00:00Z")).toEqual([]);
  await updateGroup(db, event, groupId, { archived: true });
  expect(await grants("2026-03-29T12:00Z")).toEqual([]);
  await updateGroup(db, event, groupId, { archived: false });
  expect(await grants("2026-03-29T12:00Z")).toEqual(active);
  expect(await grants("2026-03-30T12:00Z")).toEqual([]);
  expect(await db.query.groupAssignment.findMany({ where: { userId } })).toHaveLength(2);
  expect(await db.query.user.findFirst({ where: { id: userId } })).toMatchObject({ adminRole: "none" });
});

it("ends and corrects one term without rewriting the other or losing the original dates", async () => {
  const { id: userId } = await createUser();
  const event = request();
  const slug = crypto.randomUUID();
  const groupId = await createGroup(db, event, { slug, displayName: "Example" });
  const id = await assignGroup(db, event, { userId, groupId });
  const next = await assignGroup(db, event, { userId, groupId, startDate: "2027-01-01" });
  const day = new Date("2026-05-01");
  expect(await effectiveGroups(db, userId, day)).toEqual([{ id: groupId, slug }]);
  await updateGroupAssignment(db, event, id, { endDate: "2026-04-30" });
  expect(await effectiveGroups(db, userId, day)).toEqual([]);
  await updateGroupAssignment(db, event, id, { startDate: "2026-01-01", endDate: "2026-05-01" });
  expect(await effectiveGroups(db, userId, day)).toEqual([{ id: groupId, slug }]);
  expect(await db.query.groupAssignment.findFirst({ where: { id: next } })).toMatchObject({
    startDate: "2027-01-01",
    endDate: null,
  });
  const entries = await db.select().from(auditLog).where(eq(auditLog.targetId, id));
  expect(entries).toHaveLength(3);
  expect(entries.find((entry) => entry.action === "group_assignment.create")).toMatchObject({
    userId: admin.id,
    metadata: { assignment: { userId, groupId, startDate: null, endDate: null } },
  });
  expect(
    entries.filter((entry) => entry.action === "group_assignment.update").map((entry) => entry.metadata),
  ).toContainEqual(
    expect.objectContaining({
      before: expect.objectContaining({ userId, groupId, endDate: "2026-04-30" }),
      after: expect.objectContaining({ userId, groupId, endDate: "2026-05-01" }),
    }),
  );
});

it("rejects reversed dates and prevents deleting either end of an assignment", async () => {
  const { id: userId } = await createUser();
  const event = request();
  const groupId = await createGroup(db, event, { slug: crypto.randomUUID(), displayName: "Example" });
  const id = await assignGroup(db, event, { userId, groupId, startDate: "2027-01-01" });
  await expect(updateGroupAssignment(db, event, id, { endDate: "2026-12-31" })).rejects.toMatchObject({
    cause: { constraint_name: "group_assignment_dates" },
  });
  await expect(db.delete(user).where(eq(user.id, userId))).rejects.toMatchObject({
    cause: { constraint_name: "group_assignment_user_id_user_id_fkey" },
  });
  await expect(db.delete(userGroup).where(eq(userGroup.id, groupId))).rejects.toMatchObject({
    cause: { constraint_name: "group_assignment_group_id_user_group_id_fkey" },
  });
  expect(await db.query.groupAssignment.findFirst({ where: { id } })).toMatchObject({ userId, groupId, endDate: null });
});

it("rolls back a grant if its audit write fails", async () => {
  const { id: userId } = await createUser();
  const groupId = await createGroup(db, request(), { slug: crypto.randomUUID(), displayName: "Example" });
  const event = request({ ...admin, id: crypto.randomUUID() });
  await expect(assignGroup(db, event, { userId, groupId })).rejects.toMatchObject({
    cause: { constraint_name: "audit_log_user_id_user_id_fk" },
  });
  expect(await db.select().from(groupAssignment).where(eq(groupAssignment.userId, userId))).toEqual([]);
});

it.for(["none", "readonly", "no session"] as const)(
  "requires a signed-in write admin for every mutation (%s)",
  async (role) => {
    const event =
      role === "no session" ? fakeRequestEvent({ locals: { user: admin } }).event : request(await createUser(role));
    const details = { slug: crypto.randomUUID(), displayName: "Example" };
    const groupId = await createGroup(db, request(), details);
    const assignment = { userId: admin.id, groupId };
    const id = await assignGroup(db, request(), assignment);
    await expect(createGroup(db, event, { ...details, slug: crypto.randomUUID() })).rejects.toMatchObject({
      status: 404,
    });
    await expect(updateGroup(db, event, groupId, { archived: true })).rejects.toMatchObject({ status: 404 });
    await expect(assignGroup(db, event, assignment)).rejects.toMatchObject({ status: 404 });
    await expect(updateGroupAssignment(db, event, id, { endDate: "2025-01-01" })).rejects.toMatchObject({
      status: 404,
    });
  },
);
