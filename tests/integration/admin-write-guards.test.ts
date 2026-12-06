import assert from "node:assert";
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { createTestDatabase, stopTestDatabase, type TestDatabase } from "../utils/db";
import { runCommand, submitForm, type RemoteUser } from "../utils/call-remote";
import * as table from "#lib/server/db/schema.js";

// Validating a Stripe price calls Stripe; the guard under test runs after validation
vi.mock("#lib/api/stripe.remote.js", () => ({ getStripePriceMetadata: async () => ({}) }));

/**
 * Read-only admins see the admin pages but every write must be refused on the server, not only
 * hidden in the UI. Each case calls the real remote function as a read-only admin with input that
 * passes validation, so only the role check can stop it.
 */

let testDb: TestDatabase;
let db: TestDatabase["db"];
let readonlyAdmin: RemoteUser;
let otherUser: RemoteUser;
let memberId: string;
let membershipId: string;
const membershipTypeId = "guard-type";

type Remotes = {
  members: typeof import("../../src/routes/[locale=locale]/(app)/admin/members/data.remote");
  memberships: typeof import("../../src/routes/[locale=locale]/(app)/admin/memberships/data.remote");
  membershipTypes: typeof import("../../src/routes/[locale=locale]/(app)/admin/membership-types/data.remote");
  users: typeof import("../../src/routes/[locale=locale]/(app)/admin/users/data.remote");
  suggestions: typeof import("../../src/routes/[locale=locale]/(app)/admin/users/suggestions.remote");
  memberImport: typeof import("../../src/routes/[locale=locale]/(app)/admin/members/import/data.remote");
};
let remotes: Remotes;

async function createUser(adminRole: RemoteUser["adminRole"]) {
  const id = crypto.randomUUID();
  const [user] = await db
    .insert(table.user)
    .values({ id, email: `${id}@example.com`, adminRole, firstNames: "Testi", lastName: "Käyttäjä" })
    .returning();
  assert(user);
  return user;
}

beforeAll(async () => {
  testDb = await createTestDatabase();
  db = testDb.db;

  readonlyAdmin = await createUser("readonly");
  otherUser = await createUser("none");
  await db.insert(table.membershipType).values({ id: membershipTypeId, name: { fi: "Testi", en: "Test" } });
  membershipId = crypto.randomUUID();
  await db.insert(table.membership).values({
    id: membershipId,
    membershipTypeId,
    startTime: new Date("2026-08-01"),
    endTime: new Date("2027-07-31"),
    requiresStudentVerification: false,
  });
  memberId = crypto.randomUUID();
  await db
    .insert(table.member)
    .values({ id: memberId, userId: otherUser.id, membershipId, status: "awaiting_approval" });

  // The remote functions read the app's own DB module, so point it at this file's database first
  const { env } = await import("../../src/lib/server/env");
  Object.assign(env, { DATABASE_URL: testDb.connectionUri });
  remotes = {
    members: await import("../../src/routes/[locale=locale]/(app)/admin/members/data.remote"),
    memberships: await import("../../src/routes/[locale=locale]/(app)/admin/memberships/data.remote"),
    membershipTypes: await import("../../src/routes/[locale=locale]/(app)/admin/membership-types/data.remote"),
    users: await import("../../src/routes/[locale=locale]/(app)/admin/users/data.remote"),
    suggestions: await import("../../src/routes/[locale=locale]/(app)/admin/users/suggestions.remote"),
    memberImport: await import("../../src/routes/[locale=locale]/(app)/admin/members/import/data.remote"),
  };
});

afterAll(async () => {
  await stopTestDatabase(testDb);
});

const cases: { name: string; call: () => Promise<unknown> }[] = [
  { name: "approveMember", call: () => runCommand(remotes.members.approveMember, { memberId }, readonlyAdmin) },
  { name: "rejectMember", call: () => runCommand(remotes.members.rejectMember, { memberId }, readonlyAdmin) },
  {
    name: "markMemberResigned",
    call: () => runCommand(remotes.members.markMemberResigned, { memberId }, readonlyAdmin),
  },
  { name: "resignMember", call: () => runCommand(remotes.members.resignMember, { memberId }, readonlyAdmin) },
  {
    name: "reactivateMember",
    call: () => runCommand(remotes.members.reactivateMember, { memberId }, readonlyAdmin),
  },
  {
    name: "changeMemberType",
    call: () =>
      runCommand(remotes.members.changeMemberType, { memberId, targetMembershipId: membershipId }, readonlyAdmin),
  },
  {
    name: "createMember",
    call: () =>
      runCommand(
        remotes.members.createMember,
        { type: "association", organizationName: "Guard ry", membershipId, status: "active" },
        readonlyAdmin,
      ),
  },
  {
    name: "bulkApproveMembers",
    call: () => runCommand(remotes.members.bulkApproveMembers, { memberIds: [memberId] }, readonlyAdmin),
  },
  {
    name: "bulkMarkMembersResigned",
    call: () => runCommand(remotes.members.bulkMarkMembersResigned, { memberIds: [memberId] }, readonlyAdmin),
  },
  {
    name: "createMembership",
    call: () =>
      submitForm(
        remotes.memberships.createMembership,
        { membershipTypeId, startTime: "2030-08-01", endTime: "2031-07-31" },
        readonlyAdmin,
      ),
  },
  {
    name: "updateMembership",
    call: () => submitForm(remotes.memberships.updateMembership, { id: membershipId, membershipTypeId }, readonlyAdmin),
  },
  {
    name: "deleteMembership",
    call: () => submitForm(remotes.memberships.deleteMembership, { id: membershipId }, readonlyAdmin),
  },
  {
    name: "createMembershipType",
    call: () =>
      submitForm(
        remotes.membershipTypes.createMembershipType,
        { id: "guard-new-type", nameFi: "Uusi", nameEn: "New" },
        readonlyAdmin,
      ),
  },
  {
    name: "updateMembershipType",
    call: () =>
      submitForm(
        remotes.membershipTypes.updateMembershipType,
        { id: membershipTypeId, nameFi: "Muutettu", nameEn: "Changed" },
        readonlyAdmin,
      ),
  },
  {
    name: "deleteMembershipType",
    call: () => submitForm(remotes.membershipTypes.deleteMembershipType, { id: membershipTypeId }, readonlyAdmin),
  },
  {
    name: "updateUserRole",
    call: () =>
      runCommand(remotes.users.updateUserRole, { userId: otherUser.id, role: "admin" as const }, readonlyAdmin),
  },
  {
    name: "mergeUsers",
    call: () =>
      runCommand(
        remotes.users.mergeUsers,
        {
          primaryUserId: readonlyAdmin.id,
          secondaryUserId: otherUser.id,
          confirmPrimaryEmail: readonlyAdmin.email,
          confirmSecondaryEmail: otherUser.email,
        },
        readonlyAdmin,
      ),
  },
  {
    name: "dismissMergeSuggestion",
    call: () =>
      runCommand(
        remotes.suggestions.dismissMergeSuggestion,
        { userAId: readonlyAdmin.id, userBId: otherUser.id },
        readonlyAdmin,
      ),
  },
  {
    name: "importMembers",
    call: () =>
      submitForm(
        remotes.memberImport.importMembers,
        {
          rows: JSON.stringify([
            {
              firstNames: "Tuotu",
              lastName: "Jäsen",
              homeMunicipality: "Espoo",
              email: "imported@example.com",
              membershipTypeId,
              membershipStartDate: "2026-08-01",
            },
          ]),
        },
        readonlyAdmin,
      ),
  },
  {
    name: "createLegacyMembership",
    call: () =>
      runCommand(
        remotes.memberImport.createLegacyMembership,
        { membershipTypeId, startTime: "2010-08-01", endTime: "2011-07-31" },
        readonlyAdmin,
      ),
  },
  {
    name: "createLegacyMemberships",
    call: () =>
      runCommand(
        remotes.memberImport.createLegacyMemberships,
        { memberships: [{ membershipTypeId, startTime: "2011-08-01", endTime: "2012-07-31" }] },
        readonlyAdmin,
      ),
  },
];

/** Everything the refused calls could have written */
async function snapshot() {
  return {
    users: await db.select().from(table.user).orderBy(table.user.id),
    memberships: await db.select().from(table.membership),
    membershipTypes: await db.select().from(table.membershipType),
    members: await db.select().from(table.member),
    dismissals: await db.select().from(table.userMergeDismissal),
    auditLog: await db.select().from(table.auditLog),
  };
}

describe("read-only admin writes", () => {
  it.for(cases)("$name is refused with 404 and writes nothing", async ({ call }) => {
    const before = await snapshot();

    await expect(call()).rejects.toMatchObject({ status: 404 });

    expect(await snapshot()).toEqual(before);
  });
});
