import assert from "node:assert";
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { and, eq } from "drizzle-orm";
import { createTestDatabase, stopTestDatabase, type TestDatabase } from "../utils/db";
import { submitForm, type RemoteUser } from "../utils/call-remote";
import * as table from "#lib/server/db/schema.js";
import { getLL } from "#lib/server/i18n.js";

// Price IDs are checked against Stripe during validation; these tests only need any ID to pass
vi.mock("#lib/api/stripe.remote.js", () => ({ getStripePriceMetadata: async () => ({}) }));

const LL = getLL("fi");

let testDb: TestDatabase;
let db: TestDatabase["db"];
let admin: RemoteUser;
let memberships: typeof import("../../src/routes/[locale=locale]/(app)/admin/memberships/data.remote");
let membershipTypes: typeof import("../../src/routes/[locale=locale]/(app)/admin/membership-types/data.remote");

async function createType(purchasable: boolean) {
  const id = `type-${crypto.randomUUID()}`;
  await db.insert(table.membershipType).values({ id, name: { fi: id, en: id }, purchasable });
  return id;
}

async function createMembership(membershipTypeId: string) {
  const id = crypto.randomUUID();
  await db.insert(table.membership).values({
    id,
    membershipTypeId,
    stripePriceId: "price_existing",
    startTime: new Date("2026-08-01"),
    endTime: new Date("2027-07-31"),
    requiresStudentVerification: true,
  });
  return id;
}

async function addMember(membershipId: string) {
  const userId = crypto.randomUUID();
  await db.insert(table.user).values({ id: userId, email: `${userId}@example.com`, adminRole: "none" });
  await db.insert(table.member).values({ id: crypto.randomUUID(), userId, membershipId, status: "active" });
}

async function auditRows(action: string, targetId: string) {
  return db
    .select()
    .from(table.auditLog)
    .where(and(eq(table.auditLog.action, action), eq(table.auditLog.targetId, targetId)));
}

beforeAll(async () => {
  testDb = await createTestDatabase();
  db = testDb.db;
  const id = crypto.randomUUID();
  const [row] = await db
    .insert(table.user)
    .values({ id, email: `${id}@example.com`, adminRole: "admin" })
    .returning();
  assert(row);
  admin = row;

  // The remote functions read the app's own DB module, so point it at this file's database first
  const { env } = await import("../../src/lib/server/env");
  Object.assign(env, { DATABASE_URL: testDb.connectionUri });
  memberships = await import("../../src/routes/[locale=locale]/(app)/admin/memberships/data.remote");
  membershipTypes = await import("../../src/routes/[locale=locale]/(app)/admin/membership-types/data.remote");
});

afterAll(async () => {
  await stopTestDatabase(testDb);
});

describe("membership periods", () => {
  it.for([
    { purchasable: true, stored: { stripePriceId: "price_new", requiresStudentVerification: true } },
    { purchasable: false, stored: { stripePriceId: null, requiresStudentVerification: false } },
  ])("creating one for a type with purchasable $purchasable stores $stored", async ({ purchasable, stored }) => {
    const membershipTypeId = await createType(purchasable);

    await submitForm(
      memberships.createMembership,
      {
        membershipTypeId,
        stripePriceId: "price_new",
        startTime: "2030-08-01",
        endTime: "2031-07-31",
        requiresStudentVerification: true,
      },
      admin,
    );

    const [created] = await db
      .select()
      .from(table.membership)
      .where(eq(table.membership.membershipTypeId, membershipTypeId));
    expect(created).toMatchObject(stored);
    expect(await auditRows("membership.create", created?.id ?? "")).toHaveLength(1);
  });

  it("moving one to a non-purchasable type drops its price and student verification", async () => {
    const id = await createMembership(await createType(true));
    const associationType = await createType(false);

    await submitForm(
      memberships.updateMembership,
      { id, membershipTypeId: associationType, stripePriceId: "price_existing", requiresStudentVerification: true },
      admin,
    );

    const [updated] = await db.select().from(table.membership).where(eq(table.membership.id, id));
    expect(updated).toMatchObject({
      membershipTypeId: associationType,
      stripePriceId: null,
      requiresStudentVerification: false,
    });
  });

  it("can't be deleted while it has members", async () => {
    const id = await createMembership(await createType(true));
    await addMember(id);

    await expect(submitForm(memberships.deleteMembership, { id }, admin)).rejects.toMatchObject({ status: 400 });

    expect(await db.select().from(table.membership).where(eq(table.membership.id, id))).toHaveLength(1);
    expect(await auditRows("membership.delete", id)).toEqual([]);
  });

  it("is deleted when it has no members", async () => {
    const id = await createMembership(await createType(true));

    await submitForm(memberships.deleteMembership, { id }, admin);

    expect(await db.select().from(table.membership).where(eq(table.membership.id, id))).toEqual([]);
    expect(await auditRows("membership.delete", id)).toHaveLength(1);
  });
});

describe("membership types", () => {
  it("can't be created with an ID already in use", async () => {
    const id = await createType(true);

    await expect(
      submitForm(membershipTypes.createMembershipType, { id, nameFi: "Toinen", nameEn: "Other" }, admin),
    ).rejects.toMatchObject({ status: 400, body: { message: LL.admin.membershipTypes.idAlreadyExists() } });

    const [existing] = await db.select().from(table.membershipType).where(eq(table.membershipType.id, id));
    expect(existing?.name).toEqual({ fi: id, en: id });
  });

  it("can't be deleted while a membership period uses it", async () => {
    const id = await createType(true);
    await createMembership(id);

    await expect(submitForm(membershipTypes.deleteMembershipType, { id }, admin)).rejects.toMatchObject({
      status: 400,
      body: { message: LL.admin.membershipTypes.cannotDeleteInUse() },
    });

    expect(await db.select().from(table.membershipType).where(eq(table.membershipType.id, id))).toHaveLength(1);
  });

  it("is deleted when no membership period uses it", async () => {
    const id = await createType(true);

    await submitForm(membershipTypes.deleteMembershipType, { id }, admin);

    expect(await db.select().from(table.membershipType).where(eq(table.membershipType.id, id))).toEqual([]);
    expect(await auditRows("membership_type.delete", id)).toHaveLength(1);
  });
});
