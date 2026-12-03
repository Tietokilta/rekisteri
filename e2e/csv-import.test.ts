import assert from "node:assert";
import { test, expect } from "./fixtures/auth";
import postgres from "postgres";
import { drizzle } from "drizzle-orm/postgres-js";
import type { Page } from "@playwright/test";
import * as table from "#lib/server/db/schema.js";
import { relations } from "#lib/server/db/relations.js";
import { and, eq, inArray } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { route } from "../src/lib/ROUTES";
import type { Schema } from "#lib/server/db/index.js";
import { waitForHydration } from "./helpers/hydration";

// Import rules (overlaps, email matching, idempotency, batching, column order, end dates) are
// covered in tests/integration/member-import.test.ts and tests/unit/member-import.test.ts.
// These tests cover the page: upload, preview, error rendering and resolving missing memberships.

const header = "firstNames,lastName,homeMunicipality,email,membershipTypeId,membershipStartDate";

/** Start of the academic year `offset` years from the current one; the seed has memberships for -3 … +1 */
function seasonStart(offset: number) {
  const now = new Date();
  const currentYear = now.getMonth() >= 7 ? now.getFullYear() : now.getFullYear() - 1;
  return `${currentYear + offset}-08-01`;
}

async function uploadCsv(page: Page, csv: string) {
  await page.locator('input[type="file"]').setInputFiles({
    name: `import-${crypto.randomUUID()}.csv`,
    mimeType: "text/csv",
    buffer: Buffer.from(csv),
  });
}

test.describe("CSV Import", () => {
  let client: ReturnType<typeof postgres>;
  let db: PostgresJsDatabase<Schema>;

  // Track test data for cleanup
  let testUserIds: string[] = [];

  const getTestEmail = (prefix: string) => `${prefix}-${crypto.randomUUID()}@example.com`;
  const importButton = (page: Page) => page.getByRole("button", { name: /tuo.*jäsen|import.*member/i });

  test.beforeAll(async () => {
    const dbUrl = process.env.DATABASE_URL_TEST;
    assert(dbUrl, "DATABASE_URL_TEST not set");
    client = postgres(dbUrl);
    db = drizzle({ client, relations });
  });

  test.afterAll(async () => {
    await client.end();
  });

  test.afterEach(async () => {
    // Clean up test users and their related data
    for (const userId of testUserIds) {
      // Delete in correct order (foreign key constraints)
      await db.delete(table.member).where(eq(table.member.userId, userId));
      await db.delete(table.user).where(eq(table.user.id, userId));
    }
    testUserIds = [];
  });

  test("CSV import shows correct preview", async ({ adminPage }) => {
    const matti = getTestEmail("matti");
    await adminPage.goto(route("/[locale=locale]/admin/members/import", { locale: "fi" }));
    await waitForHydration(adminPage);

    // The instructions list the membership type IDs
    await expect(adminPage.getByText("varsinainen-jasen", { exact: true })).toBeVisible();
    await expect(adminPage.getByText("ulkojasen", { exact: true })).toBeVisible();

    await uploadCsv(
      adminPage,
      `${header}
Matti,Meikäläinen,Helsinki,${matti},varsinainen-jasen,${seasonStart(-1)}
Matti,Meikäläinen,Helsinki,${matti},varsinainen-jasen,${seasonStart(0)}
Liisa,Virtanen,Espoo,${getTestEmail("liisa")},ulkojasen,${seasonStart(0)}`,
    );

    await expect(adminPage.getByText("Tuonnin esikatselu")).toBeVisible();
    await expect(adminPage.getByText("Uniikkeja käyttäjiä (luotu tai päivitetty):")).toBeVisible();
    await expect(adminPage.getByText("Luotavia jäsentietueita:")).toBeVisible();
    // Three rows, all matching seeded memberships
    await expect(importButton(adminPage)).toHaveText("Tuo 3 jäsentä");

    await expect(adminPage.getByText("CSV-datan esikatselu")).toBeVisible();
    await expect(adminPage.getByRole("cell", { name: "Liisa", exact: true })).toBeVisible();
    await expect(adminPage.getByRole("cell", { name: "OK", exact: true })).toHaveCount(3);
  });

  test("CSV import validates incorrect column format", async ({ adminPage }) => {
    await adminPage.goto(route("/[locale=locale]/admin/members/import", { locale: "fi" }));
    await waitForHydration(adminPage);

    await uploadCsv(adminPage, "wrong,columns,here\nvalue1,value2,value3");

    // Verify error messages show (missing required + unknown columns)
    await expect(adminPage.getByRole("heading", { name: "Vahvistusvirheet:" })).toBeVisible();
    await expect(adminPage.getByText("Puuttuvat pakolliset sarakkeet")).toBeVisible();
    await expect(adminPage.getByText("Tuntemattomat sarakkeet")).toBeVisible();
  });

  test("shows the server's import errors", async ({ adminPage }) => {
    // Two different types in the same period for one person: the server rejects both rows
    const email = getTestEmail("overlapping-types");
    await adminPage.goto(route("/[locale=locale]/admin/members/import", { locale: "fi" }));
    await waitForHydration(adminPage);
    await uploadCsv(
      adminPage,
      `${header}
Test,User,Helsinki,${email},varsinainen-jasen,${seasonStart(0)}
Test,User,Helsinki,${email},ulkojasen,${seasonStart(0)}`,
    );
    await expect(adminPage.getByText("Tuonnin esikatselu")).toBeVisible();

    await importButton(adminPage).click();

    await expect(adminPage.getByText("Tuotiin 0 / 2 jäsentä")).toBeVisible({ timeout: 10_000 });
    await adminPage.getByText("Näytä 2 virhettä").click();
    await expect(adminPage.getByText(/Conflicting approved membership types/).first()).toBeVisible();
  });

  test.describe("Legacy Membership Creation", () => {
    // Several tests here create the same legacy membership (e.g. 2019-08-01), so keep them in order on one worker
    test.describe.configure({ mode: "default" });

    // Track memberships created for cleanup
    let testMembershipIds: string[] = [];

    // Cache-busting import page URL to ensure fresh server data after DB cleanup.
    // The adminPage browser context can cache SvelteKit's server responses.
    const importPageUrl = () => `${route("/[locale=locale]/admin/members/import", { locale: "fi" })}?_=${Date.now()}`;

    /** Last year's seeded varsinainen-jasen membership, which no test creates or deletes */
    async function seededMembershipId() {
      const [seeded] = await db
        .select({ id: table.membership.id })
        .from(table.membership)
        .where(
          and(
            eq(table.membership.membershipTypeId, "varsinainen-jasen"),
            eq(table.membership.startTime, new Date(seasonStart(-1))),
          ),
        );
      assert(seeded, "Seeded membership not found");
      return seeded.id;
    }

    test.afterEach(async () => {
      // Clean up created memberships
      for (const membershipId of testMembershipIds) {
        // First delete any member records that reference this membership
        await db.delete(table.member).where(eq(table.member.membershipId, membershipId));
        // Then delete the membership
        await db.delete(table.membership).where(eq(table.membership.id, membershipId));
      }
      testMembershipIds = [];
    });

    test("Quick Create creates legacy membership for unmatched CSV row", async ({ adminPage }) => {
      const email = getTestEmail("legacy");

      await adminPage.goto(importPageUrl());
      await waitForHydration(adminPage);
      await uploadCsv(adminPage, `${header}\nTest,User,Helsinki,${email},varsinainen-jasen,2019-08-01`);

      // Wait for analysis to complete - should show unmatched
      await expect(adminPage.getByText("Ratkaisua tarvitaan")).toBeVisible({ timeout: 10_000 });
      await expect(adminPage.getByRole("heading", { name: "Puuttuvat jäsenyydet" })).toBeVisible();

      // Verify the unmatched membership shows the type and start date
      await expect(adminPage.getByTestId("membership-type-name").first()).toBeVisible();
      await expect(adminPage.getByTestId("membership-start-date")).toHaveText("2019-08-01");

      await adminPage.getByRole("button", { name: "Pikaluo" }).click();

      // Wait for creation to complete - should show "Created!" badge
      await expect(adminPage.getByText("Luotu!")).toBeVisible({ timeout: 10_000 });

      // The page re-analyses the rows against the new membership: the row is now OK
      await expect(adminPage.getByRole("cell", { name: "OK" }).first()).toBeVisible();
      await expect(adminPage.getByText("Tuonnin esikatselu")).toBeVisible();

      const [createdMembership] = await db
        .select()
        .from(table.membership)
        .where(eq(table.membership.startTime, new Date("2019-08-01")));
      assert(createdMembership, "createdMembership not found");
      testMembershipIds.push(createdMembership.id);

      await importButton(adminPage).click();

      await expect(adminPage.getByText(/tuonti onnistui|import successful/i)).toBeVisible({ timeout: 10_000 });

      // Track created user for cleanup
      const [createdUser] = await db.select().from(table.user).where(eq(table.user.email, email));
      assert(createdUser, "createdUser not found");
      testUserIds.push(createdUser.id);
    });

    test("Create All Missing Memberships batch creates multiple legacy memberships", async ({ adminPage }) => {
      const email1 = getTestEmail("batch1");
      const email2 = getTestEmail("batch2");
      const email3 = getTestEmail("batch3");
      // Use years that definitely don't exist in seed data and won't conflict
      const csvContent = `${header}
Alice,Smith,Helsinki,${email1},varsinainen-jasen,1998-08-01
Bob,Jones,Tampere,${email2},ulkojasen,1998-08-01
Charlie,Brown,Espoo,${email3},varsinainen-jasen,1997-08-01`;

      await adminPage.goto(importPageUrl());
      await waitForHydration(adminPage);
      await uploadCsv(adminPage, csvContent);

      // Wait for analysis - should show unmatched
      await expect(adminPage.getByText("Ratkaisua tarvitaan")).toBeVisible({ timeout: 10_000 });
      await expect(adminPage.getByRole("heading", { name: "Puuttuvat jäsenyydet" })).toBeVisible();

      await adminPage.getByRole("button", { name: "Luo kaikki puuttuvat jäsenyydet" }).click();

      // varsinainen-jasen 1998, ulkojasen 1998, varsinainen-jasen 1997 = 3 unique
      await expect(adminPage.getByText("Luotu!")).toHaveCount(3, { timeout: 15_000 });

      const createdMemberships = await db
        .select({ id: table.membership.id })
        .from(table.membership)
        .where(inArray(table.membership.startTime, [new Date("1997-08-01"), new Date("1998-08-01")]));
      expect(createdMemberships).toHaveLength(3);
      testMembershipIds.push(...createdMemberships.map((m) => m.id));

      await importButton(adminPage).click();

      await expect(adminPage.getByText(/tuonti onnistui|import successful/i)).toBeVisible({ timeout: 10_000 });

      // Track created users for cleanup
      const createdUsers = await db
        .select()
        .from(table.user)
        .where(inArray(table.user.email, [email1, email2, email3]));
      testUserIds.push(...createdUsers.map((u) => u.id));
    });

    test("Link to existing membership resolves unmatched row", async ({ adminPage }) => {
      const email = getTestEmail("link");

      await adminPage.goto(importPageUrl());
      await waitForHydration(adminPage);
      // A start date with no membership, linked to an existing one instead
      await uploadCsv(adminPage, `${header}\nTest,User,Helsinki,${email},varsinainen-jasen,2016-08-01`);

      // Wait for analysis - should show unmatched
      await expect(adminPage.getByText("Ratkaisua tarvitaan")).toBeVisible({ timeout: 10_000 });

      // Find the dropdown to link to existing membership
      const selectDropdown = adminPage.locator("select").first();
      await expect(selectDropdown).toBeVisible();

      // Link to a seeded membership by id: picking by position could pick another file's membership
      const seededId = await seededMembershipId();
      await selectDropdown.selectOption(seededId);

      // Should now show "Yhdistetty" (Linked) badge
      await expect(adminPage.getByTestId("badge-linked")).toBeVisible();

      // The row should now be OK
      await expect(adminPage.getByRole("cell", { name: "OK" }).first()).toBeVisible();

      await expect(importButton(adminPage)).toBeEnabled();
      await importButton(adminPage).click();

      await expect(adminPage.getByText(/tuonti onnistui|import successful/i)).toBeVisible({ timeout: 10_000 });

      // The member is attached to the linked membership
      const [createdUser] = await db.select().from(table.user).where(eq(table.user.email, email));
      assert(createdUser, "createdUser not found");
      testUserIds.push(createdUser.id);
      const members = await db.select().from(table.member).where(eq(table.member.userId, createdUser.id));
      expect(members.map((m) => m.membershipId)).toEqual([seededId]);
    });
  });
});
