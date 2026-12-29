import assert from "node:assert";
import { afterAll, beforeAll, expect, it } from "vitest";
import { eq, sql } from "drizzle-orm";
import { createTestDatabase, stopTestDatabase, type TestDatabase } from "../utils/db";
import { fakeRequestEvent } from "../utils/request-event";
import { auditLog, groupAssignment, secondaryEmail, user, userGroup, type User } from "#lib/server/db/schema.js";
import {
  bulkAssignGroup,
  assignGroup,
  createGroup,
  effectiveGroups,
  updateGroup,
  removeGroupMember,
} from "#lib/server/groups.js";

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
    await expect(bulkAssignGroup(db, event, { groupId, userIds: [admin.id], emails: "" })).rejects.toMatchObject({
      status: 404,
    });
    await expect(removeGroupMember(db, event, groupId, crypto.randomUUID())).rejects.toMatchObject({ status: 404 });
    await expect(assignGroup(db, event, assignment)).rejects.toMatchObject({ status: 404 });
  },
);

it("previews existing accounts once, then applies exactly that set with audit", async () => {
  const first = await createUser();
  const second = await createUser();
  const event = request();
  const groupId = await createGroup(db, event, { slug: crypto.randomUUID(), displayName: "Example" });
  const [alias, expired, unverified] = ["alias@example.com", "expired@example.com", "unverified@example.com"] as const;
  await db.insert(secondaryEmail).values(
    [alias, expired, unverified].map((email) => ({
      id: crypto.randomUUID(),
      userId: second.id,
      domain: "example.com",
      email,
      verifiedAt: email === unverified ? null : new Date(),
      expiresAt: email === expired ? new Date(0) : null,
    })),
  );
  const input = {
    groupId,
    userIds: [first.id],
    emails: ` ${first.email.toUpperCase()}, ${alias}; missing@example.com\n${expired}\r\n${unverified}`,
  };
  const preview = await bulkAssignGroup(db, event, input);
  const confirm = preview.matches.map((u) => u.id);
  expect(confirm.toSorted()).toEqual([first.id, second.id].toSorted());
  expect(preview.duplicates.map((u) => u.id)).toEqual([first.id]);
  expect(preview.unmatched).toEqual(["missing@example.com", expired, unverified]);
  expect(await db.query.user.findFirst({ where: { email: "missing@example.com" } })).toBeUndefined();
  await expect(bulkAssignGroup(db, event, { ...input, confirm: [first.id] })).rejects.toMatchObject({ status: 409 });
  expect(await db.query.groupAssignment.findMany({ where: { groupId } })).toHaveLength(0);
  const attempts = await Promise.allSettled([
    bulkAssignGroup(db, event, { ...input, confirm }),
    bulkAssignGroup(db, event, { ...input, confirm }),
  ]);
  expect(attempts.map((a) => a.status).toSorted()).toEqual(["fulfilled", "rejected"]);
  const assignments = await db.query.groupAssignment.findMany({ where: { groupId } });
  expect(assignments.map((t) => t.userId).toSorted()).toEqual(confirm.toSorted());
  const audit = await db.query.auditLog.findMany({ where: { targetId: { in: assignments.map((t) => t.id) } } });
  expect(audit.map((a) => a.action)).toEqual(["group_assignment.create", "group_assignment.create"]);
  await expect(bulkAssignGroup(db, event, { ...input, confirm })).rejects.toMatchObject({ status: 409 });
  expect((await bulkAssignGroup(db, event, input)).matches).toHaveLength(0);
  await updateGroup(db, event, groupId, { archived: true });
  await expect(bulkAssignGroup(db, event, { ...input, confirm })).rejects.toMatchObject({
    status: 404,
  });
});

it("limits the combined preview of selected accounts and pasted addresses", async () => {
  const event = request();
  const groupId = await createGroup(db, event, { slug: crypto.randomUUID(), displayName: "Large group" });
  await db.execute(sql`insert into "user" (id, email)
    select 'bulk-' || i, 'bulk-' || i || '@example.com' from generate_series(1, 5000) as i`);
  const userIds = Array.from({ length: 5000 }, (_, i) => `bulk-${i + 1}`);
  const input = { groupId, userIds, emails: "bulk-1@example.com" };
  expect((await bulkAssignGroup(db, event, input)).matches).toHaveLength(5000);
  await expect(bulkAssignGroup(db, event, { ...input, emails: admin.email })).rejects.toMatchObject({ status: 413 });
});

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

it("applies removals and additions atomically in one transaction with audit", async () => {
  const event = request();
  const leaving = await createUser();
  const joining = await createUser();
  const groupId = await createGroup(db, event, { slug: crypto.randomUUID(), displayName: "Board" });
  const leavingAssignmentId = await assignGroup(db, event, { groupId, userId: leaving.id });

  const input = {
    groupId,
    userIds: [joining.id],
    emails: "",
    removeAssignmentIds: [leavingAssignmentId],
  };
  const preview = await bulkAssignGroup(db, event, input);
  expect(preview.removals.map((r) => r.assignmentId)).toEqual([leavingAssignmentId]);
  expect(preview.matches.map((m) => m.id)).toEqual([joining.id]);

  // Stale confirmation rejects without applying partial changes
  await expect(
    bulkAssignGroup(db, event, { ...input, confirm: [joining.id], confirmRemovals: [] }),
  ).rejects.toMatchObject({ status: 409 });
  expect(await db.query.groupAssignment.findMany({ where: { groupId } })).toHaveLength(1);

  await bulkAssignGroup(db, event, {
    ...input,
    confirm: [joining.id],
    confirmRemovals: [leavingAssignmentId],
  });

  const assignments = await db.query.groupAssignment.findMany({ where: { groupId } });
  expect(assignments.map((a) => a.userId)).toEqual([joining.id]);
  const addedId = assignments[0]?.id;
  expect(
    await db.query.auditLog.findFirst({ where: { targetId: leavingAssignmentId, action: "group_assignment.delete" } }),
  ).toBeDefined();
  expect(
    await db.query.auditLog.findFirst({ where: { targetId: addedId, action: "group_assignment.create" } }),
  ).toBeDefined();
});
