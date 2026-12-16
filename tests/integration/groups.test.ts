import assert from "node:assert";
import { afterAll, beforeAll, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { createTestDatabase, stopTestDatabase, type TestDatabase } from "../utils/db";
import { fakeRequestEvent } from "../utils/request-event";
import { auditLog, groupAssignment, user, userGroup, type User } from "#lib/server/db/schema.js";
import { assignGroup, createGroup, effectiveGroups, updateGroup, removeGroupMember } from "#lib/server/groups.js";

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

it("stores one row per person and group and suspends access while archived", async () => {
  const { id: userId } = await createUser();
  const event = request();
  const slug = "board";
  const groupId = await createGroup(db, event, { slug, displayName: "Board" });
  const id = await assignGroup(db, event, { groupId, userId });
  await expect(assignGroup(db, event, { groupId, userId })).rejects.toMatchObject({
    cause: { constraint_name: "group_assignment_group_user_unique" },
  });
  const assignment = await db.query.groupAssignment.findFirst({ where: { id } });
  assert(assignment);
  expect(assignment.createdAt).toBeInstanceOf(Date);
  const active = [{ id: groupId, slug, displayName: "Board" }];
  expect(await effectiveGroups(db, userId)).toEqual(active);
  await updateGroup(db, event, groupId, { archived: true });
  expect(await effectiveGroups(db, userId)).toEqual([]);
  await updateGroup(db, event, groupId, { archived: false });
  expect(await effectiveGroups(db, userId)).toEqual(active);
  expect(await db.query.auditLog.findFirst({ where: { targetId: id } })).toMatchObject({
    userId: admin.id,
    action: "group_assignment.create",
    metadata: { assignment: { id, groupId, userId } },
  });
  await expect(db.delete(user).where(eq(user.id, userId))).rejects.toMatchObject({
    cause: { constraint_name: "group_assignment_user_id_user_id_fkey" },
  });
  await expect(db.delete(userGroup).where(eq(userGroup.id, groupId))).rejects.toMatchObject({
    cause: { constraint_name: "group_assignment_group_id_user_group_id_fkey" },
  });
  expect(await db.query.groupAssignment.findFirst({ where: { id } })).toMatchObject({
    userId,
    groupId,
    createdAt: assignment.createdAt,
  });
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
    await expect(createGroup(db, event, { ...details, slug: crypto.randomUUID() })).rejects.toMatchObject({
      status: 404,
    });
    await expect(updateGroup(db, event, groupId, { archived: true })).rejects.toMatchObject({ status: 404 });
    await expect(removeGroupMember(db, event, groupId, crypto.randomUUID())).rejects.toMatchObject({ status: 404 });
    await expect(assignGroup(db, event, assignment)).rejects.toMatchObject({ status: 404 });
  },
);

it("removes one assignment with an audit entry and rejects stale removals after rejoining", async () => {
  const event = request();
  const { id: userId } = await createUser();
  const groupId = await createGroup(db, event, { slug: crypto.randomUUID(), displayName: "Board" });
  const id = await assignGroup(db, event, { groupId, userId });
  const remove = () => removeGroupMember(db, event, groupId, id);
  await remove();
  expect(await db.query.groupAssignment.findFirst({ where: { id } })).toBeUndefined();
  expect(
    await db.query.auditLog.findFirst({ where: { targetId: id, action: "group_assignment.delete" } }),
  ).toMatchObject({
    userId: admin.id,
    metadata: { assignment: { id, userId, groupId } },
  });
  const replacement = await assignGroup(db, event, { groupId, userId });
  await expect(remove()).rejects.toMatchObject({ status: 409 });
  expect(await db.query.groupAssignment.findFirst({ where: { groupId, userId } })).toMatchObject({ id: replacement });
});
