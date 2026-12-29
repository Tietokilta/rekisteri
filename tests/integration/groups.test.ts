import assert from "node:assert";
import { afterAll, beforeAll, expect, it } from "vitest";
import { eq, sql } from "drizzle-orm";
import { createTestDatabase, stopTestDatabase, type TestDatabase } from "../utils/db";
import { fakeRequestEvent } from "../utils/request-event";
import {
  auditLog,
  groupAssignment,
  groupInclusion,
  secondaryEmail,
  user,
  userGroup,
  type User,
} from "#lib/server/db/schema.js";
import {
  bulkAssignGroup,
  assignGroup,
  createGroup,
  includeGroup,
  groupList,
  roster,
  unlinkGroup,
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
    await expect(includeGroup(db, event, groupId, crypto.randomUUID())).rejects.toMatchObject({ status: 404 });
    await expect(unlinkGroup(db, event, groupId, crypto.randomUUID())).rejects.toMatchObject({ status: 404 });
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
    confirmRemovals: [{ assignmentId: leavingAssignmentId, via: [] }],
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

async function newGroup() {
  const slug = crypto.randomUUID();
  return createGroup(db, request(), { slug, displayName: slug });
}

function link(parentGroupId: string, childGroupId: string) {
  return { id: crypto.randomUUID(), parentGroupId, childGroupId };
}

it("deduplicates direct and inherited paths and suspends only those through archived groups", async () => {
  const { id: userId } = await createUser();
  const [a, b, c, d] = await Promise.all([newGroup(), newGroup(), newGroup(), newGroup()]);
  const groups = async () => (await effectiveGroups(db, userId)).map((g) => g.id).toSorted();
  await assignGroup(db, request(), { groupId: a, userId });
  await db.insert(groupInclusion).values([link(b, a), link(c, a), link(d, b), link(d, c)]);
  expect(await groups()).toEqual([a, b, c, d].toSorted());
  await updateGroup(db, request(), b, { archived: true });
  expect(await groups()).toEqual([a, c, d].toSorted());
  await updateGroup(db, request(), c, { archived: true });
  expect(await groups()).toEqual([a]);
  const assignment = await assignGroup(db, request(), { groupId: d, userId });
  await updateGroup(db, request(), b, { archived: false });
  expect(await groups()).toEqual([a, b, d].toSorted());
  await removeGroupMember(db, request(), d, assignment);
  expect(await groups()).toEqual([a, b, d].toSorted());
  await updateGroup(db, request(), a, { archived: true });
  expect(await groups()).toEqual([]);
});

it("rejects cycles including archived groups, multi-row writes and changes to existing links", async () => {
  const [a, b, c] = await Promise.all([newGroup(), newGroup(), newGroup()]);
  const cycle = { cause: { constraint_name: "group_inclusion_cycle" } };
  await expect(db.insert(groupInclusion).values(link(a, a))).rejects.toMatchObject({
    cause: { constraint_name: "group_inclusion_not_self" },
  });
  await expect(db.insert(groupInclusion).values([link(a, b), link(b, a)])).rejects.toMatchObject(cycle);
  const last = link(b, c);
  await db.insert(groupInclusion).values([link(a, b), last]);
  await updateGroup(db, request(), b, { archived: true });
  await expect(db.insert(groupInclusion).values(link(c, a))).rejects.toMatchObject(cycle);
  await expect(
    db.update(groupInclusion).set({ childGroupId: a }).where(eq(groupInclusion.id, last.id)),
  ).rejects.toMatchObject(cycle);
});

it("checks restored links with the empty search path used by pg_dump", async () => {
  const [a, b] = await Promise.all([newGroup(), newGroup()]);
  await db.insert(groupInclusion).values(link(a, b));
  await expect(
    db.transaction(async (tx) => {
      await tx.execute(sql`set local search_path = ''`);
      await tx.execute(sql`insert into public.group_inclusion (id, parent_group_id, child_group_id)
        values (${crypto.randomUUID()}, ${b}, ${a})`);
    }),
  ).rejects.toMatchObject({ cause: { constraint_name: "group_inclusion_cycle" } });
});

it.for(["repeatable read", "serializable"] as const)(
  "rejects links with a stale %s snapshot",
  async (isolationLevel) => {
    const parent = await newGroup();
    const child = await newGroup();
    await expect(
      db.transaction(
        async (tx) => {
          await tx.insert(groupInclusion).values(link(parent, child));
        },
        { isolationLevel },
      ),
    ).rejects.toMatchObject({ cause: { code: "25000" } });
  },
);

it("serializes concurrent links even when their endpoints are disjoint", async () => {
  const [a, b, c, d] = await Promise.all([newGroup(), newGroup(), newGroup(), newGroup()]);
  await db.insert(groupInclusion).values([link(a, b), link(c, d)]);
  const { second } = await db.transaction(async (tx) => {
    await tx.insert(groupInclusion).values(link(b, c));
    const second = Promise.allSettled([db.insert(groupInclusion).values(link(d, a))]);
    // Keep the first edge uncommitted until the other writer is waiting on it.
    const waiting = sql`
      select 1 from pg_locks where locktype = 'advisory' and not granted
      and pg_backend_pid() = any(pg_blocking_pids(pid))
    `;
    await expect.poll(() => tx.execute(waiting), { timeout: 5000 }).toHaveLength(1);
    return { second };
  });
  expect(await second).toMatchObject([
    { status: "rejected", reason: { cause: { constraint_name: "group_inclusion_cycle" } } },
  ]);
});

it("counts a lost membership once when overlapping links are removed concurrently", async () => {
  const [parent, a, b] = await Promise.all([newGroup(), newGroup(), newGroup()]);
  const links = [link(parent, a), link(parent, b)];
  await db.insert(groupInclusion).values(links);
  for (const groupId of [a, b]) await assignGroup(db, request(), { groupId, userId: admin.id });
  await Promise.all(links.map(({ id }) => unlinkGroup(db, request(), parent, id)));
  const audit = await db.query.auditLog.findMany({ where: { targetId: { in: links.map((l) => l.id) } } });
  expect(audit).toHaveLength(2);
  for (const affected of [0, 1])
    expect(audit).toContainEqual(expect.objectContaining({ metadata: expect.objectContaining({ affected }) }));
});

it("audits only the net change, allows unlinking archived groups and rejects stale links", async () => {
  const parent = await newGroup();
  const child = await newGroup();
  const { id: userId } = await createUser();
  const event = request();
  await assignGroup(db, event, { groupId: parent, userId });
  await assignGroup(db, event, { groupId: child, userId });
  await assignGroup(db, event, { groupId: child, userId: admin.id });
  const id = await includeGroup(db, event, parent, child);
  const audit = (action: string) => db.query.auditLog.findFirst({ where: { targetId: id, action } });
  expect(await audit("group_inclusion.create")).toMatchObject({
    userId: admin.id,
    metadata: { parentGroupId: parent, childGroupId: child, affected: 1 },
  });
  await expect(includeGroup(db, event, parent, child)).rejects.toMatchObject({
    cause: { constraint_name: "group_inclusion_parent_child_unique" },
  });
  await expect(unlinkGroup(db, event, child, id)).rejects.toMatchObject({ status: 409 });
  await updateGroup(db, event, child, { archived: true });
  await unlinkGroup(db, event, parent, id);
  expect(await audit("group_inclusion.delete")).toMatchObject({ metadata: { affected: 0 } });
  await expect(includeGroup(db, event, parent, child)).rejects.toMatchObject({ status: 404 });
  await updateGroup(db, event, child, { archived: false });
  await includeGroup(db, event, parent, child);
  await expect(unlinkGroup(db, event, parent, id)).rejects.toMatchObject({ status: 409 });
});

it("counts members once and requires explicit opt-in to add inherited users directly", async () => {
  const parent = await newGroup();
  const child = await newGroup();
  const { id: userId, email } = await createUser();
  const event = request();
  await assignGroup(db, event, { groupId: child, userId });
  await includeGroup(db, event, parent, child);
  const input = { groupId: parent, userIds: [], emails: email };
  const rows = roster(db);
  const read = () => db.select().from(rows).where(eq(rows.groupId, parent));
  expect(await read()).toMatchObject([{ userId, assignmentId: null, via: [{ id: child }] }]);
  expect(await bulkAssignGroup(db, event, input)).toMatchObject({
    matches: [],
    inherited: [{ id: userId }],
    duplicates: [],
  });
  await expect(bulkAssignGroup(db, event, { ...input, confirm: [userId] })).rejects.toMatchObject({ status: 409 });
  await bulkAssignGroup(db, event, { ...input, includeInherited: true, confirm: [userId] });
  expect(await read()).toMatchObject([{ userId, assignmentId: expect.any(String), via: [{ id: child }] }]);
  expect((await groupList(db)).find((g) => g.id === parent)?.memberCount).toBe(1);
  expect(await bulkAssignGroup(db, event, input)).toMatchObject({
    matches: [],
    inherited: [],
    duplicates: [{ id: userId }],
  });
  const [member] = await read();
  assert(member?.assignmentId);
  const removeAssignmentIds = [member.assignmentId];
  const removal = { groupId: parent, userIds: [], emails: "", removeAssignmentIds };
  const preview = await bulkAssignGroup(db, event, removal);
  expect(preview.removals).toMatchObject([{ id: userId, via: [{ id: child }] }]);
  await bulkAssignGroup(db, event, {
    ...removal,
    confirmRemovals: [{ assignmentId: member.assignmentId, via: [child] }],
  });
  expect(await read()).toMatchObject([{ userId, assignmentId: null, via: [{ id: child }] }]);
});

it("keeps the direct assignment if the previewed inheritance disappears before confirmation", async () => {
  const parent = await newGroup();
  const child = await newGroup();
  const { id: userId } = await createUser();
  const event = request();
  const assignmentId = await assignGroup(db, event, { groupId: parent, userId });
  await assignGroup(db, event, { groupId: child, userId });
  const linkId = await includeGroup(db, event, parent, child);
  const input = { groupId: parent, userIds: [], emails: "", removeAssignmentIds: [assignmentId] };
  const preview = await bulkAssignGroup(db, event, input);
  expect(preview.removals).toMatchObject([{ assignmentId, via: [{ id: child }] }]);
  await unlinkGroup(db, event, parent, linkId);
  await expect(
    bulkAssignGroup(db, event, { ...input, confirmRemovals: [{ assignmentId, via: [child] }] }),
  ).rejects.toMatchObject({ status: 409 });
  const fresh = await bulkAssignGroup(db, event, input);
  expect(fresh.removals).toMatchObject([{ assignmentId, via: [] }]);
});
