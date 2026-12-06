import assert from "node:assert";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq, inArray } from "drizzle-orm";
import { createTestDatabase, stopTestDatabase, type TestDatabase } from "../utils/db";
import * as table from "#lib/server/db/schema.js";
import type { CsvRow } from "#lib/shared/member-import.js";
import { createLegacyMemberships, IMPORT_BATCH_SIZE, importMemberRows } from "#lib/server/member-import.js";

// Between the 2024 and 2025 periods' ends: 2024 is over, 2025 is current
const now = new Date("2026-01-15T12:00:00Z");

const ids = {
  regular2024: crypto.randomUUID(),
  regular2025: crypto.randomUUID(),
  external2025: crypto.randomUUID(),
  boundaryA: crypto.randomUUID(),
  boundaryB: crypto.randomUUID(),
};

function email(prefix: string) {
  return `${prefix}-${crypto.randomUUID()}@example.com`;
}

function row(overrides: Partial<CsvRow> = {}): CsvRow {
  return {
    firstNames: "Test",
    lastName: "User",
    homeMunicipality: "Helsinki",
    email: email("row"),
    membershipTypeId: "regular",
    membershipStartDate: "2025-08-01",
    ...overrides,
  };
}

describe("member import", () => {
  let testDb: TestDatabase;
  let db: TestDatabase["db"];

  async function insertUser(values: Partial<table.User> & { email: string }) {
    const id = crypto.randomUUID();
    await db.insert(table.user).values({ id, firstNames: "Original", lastName: "Name", ...values });
    return id;
  }

  async function userByEmail(address: string) {
    const [user] = await db.select().from(table.user).where(eq(table.user.email, address));
    return user;
  }

  async function requireUser(address: string) {
    const user = await userByEmail(address);
    assert(user, `No user with ${address}`);
    return user;
  }

  async function membersOf(userId: string) {
    return db
      .select({ membershipId: table.member.membershipId, status: table.member.status })
      .from(table.member)
      .where(eq(table.member.userId, userId))
      .orderBy(table.member.membershipId);
  }

  beforeAll(async () => {
    testDb = await createTestDatabase();
    db = testDb.db;

    await db.insert(table.membershipType).values([
      { id: "regular", name: { fi: "Varsinainen jäsen", en: "Regular member" } },
      { id: "external", name: { fi: "Ulkojäsen", en: "External member" } },
      { id: "boundary-a", name: { fi: "Raja A", en: "Boundary A" } },
      { id: "boundary-b", name: { fi: "Raja B", en: "Boundary B" } },
    ]);
    await db.insert(table.membership).values([
      {
        id: ids.regular2024,
        membershipTypeId: "regular",
        startTime: new Date("2024-08-01"),
        endTime: new Date("2025-07-31"),
        requiresStudentVerification: true,
      },
      {
        id: ids.regular2025,
        membershipTypeId: "regular",
        startTime: new Date("2025-08-01"),
        endTime: new Date("2026-07-31"),
        requiresStudentVerification: true,
      },
      {
        id: ids.external2025,
        membershipTypeId: "external",
        startTime: new Date("2025-08-01"),
        endTime: new Date("2026-07-31"),
        requiresStudentVerification: false,
      },
      // Two types whose periods share one instant: end of A is start of B
      {
        id: ids.boundaryA,
        membershipTypeId: "boundary-a",
        startTime: new Date("2012-01-01"),
        endTime: new Date("2013-01-01"),
        requiresStudentVerification: false,
      },
      {
        id: ids.boundaryB,
        membershipTypeId: "boundary-b",
        startTime: new Date("2013-01-01"),
        endTime: new Date("2014-01-01"),
        requiresStudentVerification: false,
      },
    ]);
  });

  afterAll(async () => {
    await stopTestDatabase(testDb);
  });

  it("creates new users with members, active or resigned by the membership's end", async () => {
    const address = email("new");
    const result = await importMemberRows(
      db,
      [
        row({ email: address, membershipStartDate: "2024-08-01" }),
        row({ email: address, membershipStartDate: "2025-08-01" }),
      ],
      { now },
    );

    expect(result).toEqual({ successCount: 2, totalRows: 2, errors: [], newUsersCreated: 1, membersCreated: 2 });
    const user = await requireUser(address);
    expect(user).toMatchObject({
      firstNames: "Test",
      lastName: "User",
      homeMunicipality: "Helsinki",
      adminRole: "none",
      isAllowedEmails: false,
    });
    expect(await membersOf(user.id)).toEqual(
      expect.arrayContaining([
        { membershipId: ids.regular2024, status: "resigned" },
        { membershipId: ids.regular2025, status: "active" },
      ]),
    );
    expect(await membersOf(user.id)).toHaveLength(2);
  });

  it("matches an existing user's primary email case-insensitively", async () => {
    const address = email("primary");
    const userId = await insertUser({ email: address });

    const result = await importMemberRows(db, [row({ email: address.toUpperCase() })], { now });

    expect(result.errors).toEqual([]);
    expect(result.newUsersCreated).toBe(0);
    expect(await membersOf(userId)).toEqual([{ membershipId: ids.regular2025, status: "active" }]);
  });

  it("attaches the member to the user who owns a verified secondary email and updates their profile", async () => {
    const secondary = email("verified-secondary");
    const userId = await insertUser({ email: email("owner"), homeMunicipality: "Tampere" });
    await db.insert(table.secondaryEmail).values({
      id: crypto.randomUUID(),
      userId,
      email: secondary,
      domain: "example.com",
      verifiedAt: new Date(),
    });

    const result = await importMemberRows(db, [row({ email: secondary, firstNames: "Imported" })], { now });

    expect(result).toMatchObject({ successCount: 1, newUsersCreated: 0, membersCreated: 1 });
    expect(await userByEmail(secondary)).toBeUndefined();
    expect(await membersOf(userId)).toEqual([{ membershipId: ids.regular2025, status: "active" }]);
    const [owner] = await db.select().from(table.user).where(eq(table.user.id, userId));
    expect(owner).toMatchObject({ firstNames: "Imported", lastName: "User", homeMunicipality: "Helsinki" });
  });

  it("creates a new user for an email that is only an unverified secondary email", async () => {
    const unverified = email("unverified-secondary");
    const userId = await insertUser({ email: email("claimant") });
    await db.insert(table.secondaryEmail).values({
      id: crypto.randomUUID(),
      userId,
      email: unverified,
      domain: "example.com",
      verifiedAt: null,
    });

    const result = await importMemberRows(db, [row({ email: unverified, firstNames: "New" })], { now });

    expect(result).toMatchObject({ successCount: 1, newUsersCreated: 1 });
    expect(await userByEmail(unverified)).toMatchObject({ firstNames: "New" });
    expect(await membersOf(userId)).toEqual([]);
    const [claimant] = await db.select().from(table.user).where(eq(table.user.id, userId));
    expect(claimant?.firstNames).toBe("Original");
  });

  it("sets isAllowedEmails from the CSV for new users", async () => {
    const values = ["true", "yes", "YES", " True ", "false", "no", "", undefined];
    const rows = values.map((value) => row({ email: email("allowed"), isAllowedEmails: value }));

    await importMemberRows(db, rows, { now });

    const users = await db
      .select({ email: table.user.email, isAllowedEmails: table.user.isAllowedEmails })
      .from(table.user)
      .where(
        inArray(
          table.user.email,
          rows.map((r) => r.email),
        ),
      );
    const allowedByEmail = new Map(users.map((user) => [user.email, user.isAllowedEmails]));
    expect(rows.map((r) => allowedByEmail.get(r.email))).toEqual([true, true, true, true, false, false, false, false]);
  });

  it("keeps an existing user's isAllowedEmails while updating their name", async () => {
    const address = email("keep-allowed");
    const userId = await insertUser({ email: address, isAllowedEmails: true });

    await importMemberRows(db, [row({ email: address, firstNames: "Updated", isAllowedEmails: "false" })], { now });

    const [user] = await db.select().from(table.user).where(eq(table.user.id, userId));
    expect(user).toMatchObject({ isAllowedEmails: true, firstNames: "Updated" });
  });

  it("rejects every row of a person whose imported types overlap each other", async () => {
    const address = email("overlap-in-import");
    const result = await importMemberRows(
      db,
      [row({ email: address }), row({ email: address, membershipTypeId: "external" })],
      { now },
    );

    expect(result.successCount).toBe(0);
    expect(result.errors).toEqual([
      { row: 1, email: address, error: expect.stringContaining("Conflicting approved membership types") },
      { row: 2, email: address, error: expect.stringContaining("in the import") },
    ]);
    expect(await userByEmail(address)).toBeUndefined();
  });

  it("imports other people's rows when one person's rows conflict", async () => {
    const conflicting = email("conflicting");
    const fine = email("fine");
    const result = await importMemberRows(
      db,
      [row({ email: conflicting }), row({ email: fine }), row({ email: conflicting, membershipTypeId: "external" })],
      { now },
    );

    expect(result).toMatchObject({ successCount: 1, totalRows: 3, newUsersCreated: 1, membersCreated: 1 });
    expect(result.errors.map((e) => e.row)).toEqual([1, 3]);
  });

  it("rejects a type that overlaps the user's existing approved membership and leaves the user unchanged", async () => {
    const address = email("existing-overlap");
    const userId = await insertUser({ email: address, firstNames: "Existing" });
    await db
      .insert(table.member)
      .values({ id: crypto.randomUUID(), userId, membershipId: ids.regular2025, status: "resigned" });

    const result = await importMemberRows(
      db,
      [row({ email: address, firstNames: "Changed", membershipTypeId: "external" })],
      { now },
    );

    expect(result.successCount).toBe(0);
    expect(result.errors).toEqual([
      { row: 1, email: address, error: expect.stringContaining("overlaps existing regular") },
    ]);
    expect(await membersOf(userId)).toEqual([{ membershipId: ids.regular2025, status: "resigned" }]);
    const [user] = await db.select().from(table.user).where(eq(table.user.id, userId));
    expect(user?.firstNames).toBe("Existing");
  });

  it("ignores existing members that are not approved when checking overlaps", async () => {
    const address = email("pending-existing");
    const userId = await insertUser({ email: address });
    await db
      .insert(table.member)
      .values({ id: crypto.randomUUID(), userId, membershipId: ids.regular2025, status: "awaiting_payment" });

    const result = await importMemberRows(db, [row({ email: address, membershipTypeId: "external" })], { now });

    expect(result.errors).toEqual([]);
    expect(await membersOf(userId)).toHaveLength(2);
  });

  it("allows different types whose periods only share a boundary", async () => {
    const address = email("touching");
    const result = await importMemberRows(
      db,
      [
        row({ email: address, membershipTypeId: "boundary-a", membershipStartDate: "2012-01-01" }),
        row({ email: address, membershipTypeId: "boundary-b", membershipStartDate: "2013-01-01" }),
      ],
      { now },
    );

    expect(result).toMatchObject({ successCount: 2, errors: [] });
    const user = await requireUser(address);
    expect(await membersOf(user.id)).toHaveLength(2);
  });

  it.for([
    {
      case: "an unknown type",
      overrides: { membershipTypeId: "missing" },
      error: 'Membership type ID "missing" not found',
    },
    {
      case: "a type with no memberships",
      overrides: { membershipTypeId: "no-periods" },
      error: 'No memberships found for type "no-periods"',
    },
    {
      case: "a start date with no membership",
      overrides: { membershipStartDate: "2019-08-01" },
      error: 'No membership found for type "regular" starting on 2019-08-01',
    },
    {
      case: "an invalid start date",
      overrides: { membershipStartDate: "not-a-date" },
      error: 'Invalid membership start date "not-a-date"',
    },
  ])("reports $case and imports the other rows", async ({ overrides, error }) => {
    await db
      .insert(table.membershipType)
      .values({ id: "no-periods", name: { fi: "Ei kausia", en: "No periods" } })
      .onConflictDoNothing();
    const bad = row({ email: email("bad"), ...overrides });
    const good = row({ email: email("good") });

    const result = await importMemberRows(db, [good, bad], { now });

    expect(result).toMatchObject({ successCount: 1, totalRows: 2, membersCreated: 1 });
    expect(result.errors).toEqual([{ row: 2, email: bad.email, error }]);
    expect(await userByEmail(bad.email)).toBeUndefined();
  });

  it("is idempotent: importing the same rows twice adds no users or members", async () => {
    const rows = [row({ email: email("again") }), row({ email: email("again") }), row({ email: email("again") })];

    const first = await importMemberRows(db, rows, { now });
    const second = await importMemberRows(db, rows, { now });

    expect(first).toMatchObject({ successCount: 3, newUsersCreated: 3, membersCreated: 3 });
    expect(second).toMatchObject({ successCount: 3, errors: [], newUsersCreated: 0, membersCreated: 0 });
    const users = await db
      .select({ id: table.user.id })
      .from(table.user)
      .where(
        inArray(
          table.user.email,
          rows.map((r) => r.email),
        ),
      );
    expect(users).toHaveLength(3);
    const members = await db
      .select()
      .from(table.member)
      .where(
        inArray(
          table.member.userId,
          users.map((u) => u.id),
        ),
      );
    expect(members).toHaveLength(3);
  });

  it("imports more rows than fit in two batches", async () => {
    const rowCount = IMPORT_BATCH_SIZE * 2 + 1;
    const rows = Array.from({ length: rowCount }, (_, i) =>
      row({ email: email(`batch-${i}`), firstNames: `First${i}` }),
    );

    const result = await importMemberRows(db, rows, { now });

    expect(result).toEqual({
      successCount: rowCount,
      totalRows: rowCount,
      errors: [],
      newUsersCreated: rowCount,
      membersCreated: rowCount,
    });
    const members = await db
      .select({ id: table.member.id })
      .from(table.member)
      .innerJoin(table.user, eq(table.user.id, table.member.userId))
      .where(
        inArray(
          table.user.email,
          rows.map((r) => r.email),
        ),
      );
    expect(members).toHaveLength(rowCount);
  });

  it("imports several types and years after creating the missing legacy memberships", async () => {
    const created = await createLegacyMemberships(db, [
      { membershipTypeId: "regular", startTime: "2020-08-01", endTime: "2021-07-31" },
      { membershipTypeId: "regular", startTime: "2021-08-01", endTime: "2022-07-31" },
      { membershipTypeId: "external", startTime: "2021-08-01", endTime: "2022-07-31" },
    ]);
    expect(created).toHaveLength(3);
    expect(created.map((m) => m.stripePriceId)).toEqual([null, null, null]);
    expect(created.map((m) => m.requiresStudentVerification)).toEqual([false, false, false]);

    const long = email("long-history");
    const switched = email("switched");
    const result = await importMemberRows(
      db,
      [
        row({ email: long, membershipStartDate: "2020-08-01" }),
        row({ email: long, membershipStartDate: "2021-08-01" }),
        row({ email: long, membershipStartDate: "2024-08-01" }),
        row({ email: long, membershipStartDate: "2025-08-01" }),
        row({ email: switched, membershipTypeId: "external", membershipStartDate: "2021-08-01" }),
        row({ email: switched, membershipStartDate: "2025-08-01" }),
      ],
      { now },
    );

    expect(result).toEqual({ successCount: 6, totalRows: 6, errors: [], newUsersCreated: 2, membersCreated: 6 });
    const longUser = await requireUser(long);
    const longMembers = await membersOf(longUser.id);
    expect(longMembers).toHaveLength(4);
    expect(longMembers.filter((m) => m.status === "active")).toEqual([
      { membershipId: ids.regular2025, status: "active" },
    ]);
    const switchedUser = await requireUser(switched);
    const externalLegacy = created.find((m) => m.membershipTypeId === "external");
    expect(await membersOf(switchedUser.id)).toEqual(
      expect.arrayContaining([
        { membershipId: externalLegacy?.id, status: "resigned" },
        { membershipId: ids.regular2025, status: "active" },
      ]),
    );
  });

  it("skips legacy memberships whose type and start already exist", async () => {
    const input = { membershipTypeId: "external", startTime: "2018-08-01", endTime: "2019-07-31" };

    const [first] = await createLegacyMemberships(db, [input]);
    const again = await createLegacyMemberships(db, [
      input,
      { membershipTypeId: "regular", startTime: "2024-08-01", endTime: "2025-07-31" },
    ]);

    expect(first).toMatchObject({ membershipTypeId: "external", stripePriceId: null });
    expect(first?.endTime).toEqual(new Date("2019-07-31"));
    expect(again).toEqual([]);
  });
});
