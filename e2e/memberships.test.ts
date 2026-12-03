import { test, expect } from "./fixtures/db";
import * as table from "#lib/server/db/schema.js";
import { and, eq } from "drizzle-orm";
import { route } from "../src/lib/ROUTES";
import { waitForHydration } from "./helpers/hydration";
import { waitForSheet } from "./helpers/sheet";

// Which fields a non-purchasable type keeps and the refusal to delete a period with members are
// tested in tests/integration/membership-admin.test.ts.
test.describe("Memberships Admin", () => {
  // Track test memberships for cleanup
  let testMembershipIds: string[] = [];

  // Use existing membership type IDs from seed data
  const membershipTypeId = "varsinainen-jasen";
  const alternateMembershipTypeId = "ulkojasen";

  test.afterEach(async ({ db }) => {
    // Clean up test memberships
    for (const id of testMembershipIds) {
      await db.delete(table.membership).where(eq(table.membership.id, id));
    }
    testMembershipIds = [];
  });

  test("creates a membership period", async ({ adminPage, db }) => {
    // The unique (type, start) index keeps other tests from using this period
    const startTime = new Date("2037-08-01");
    try {
      await adminPage.goto(route("/[locale=locale]/admin/memberships", { locale: "fi" }));
      await waitForHydration(adminPage);

      await adminPage.getByRole("button", { name: "Luo uusi jäsenyys" }).click();
      const sheet = await waitForSheet(adminPage, "Luo uusi jäsenyys");
      await sheet.getByLabel("Tyyppi").selectOption(membershipTypeId);
      await sheet.getByLabel("Stripe hintakoodi").fill("");
      await sheet.getByLabel("Alkamisaika").fill("2037-08-01");
      await sheet.getByLabel("Päättymisaika").fill("2038-07-31");
      await sheet.getByRole("button", { name: "Lisää jäsenyys" }).click();

      await expect(sheet).toBeHidden();
      await expect(adminPage.getByRole("button", { name: /Varsinainen jäsen.*31\.7\.2038/ })).toBeVisible();
    } finally {
      await db
        .delete(table.membership)
        .where(and(eq(table.membership.membershipTypeId, membershipTypeId), eq(table.membership.startTime, startTime)));
    }
  });

  test("can update membership type and student verification", async ({ adminPage, db }) => {
    // Create a test membership to edit
    const testMembershipId = crypto.randomUUID();

    await db.insert(table.membership).values({
      id: testMembershipId,
      membershipTypeId,
      stripePriceId: null,
      startTime: new Date(2032, 7, 1),
      endTime: new Date(2033, 6, 31),
      requiresStudentVerification: false,
    });
    testMembershipIds.push(testMembershipId);

    await adminPage.goto(route("/[locale=locale]/admin/memberships", { locale: "fi" }));
    await waitForHydration(adminPage);

    // Find and click our test membership (date display shows end year: 31.7.2033)
    await adminPage
      .getByRole("button", { name: /Varsinainen jäsen.*31\.7\.2033/ })
      .first()
      .click();
    const sheet = await waitForSheet(adminPage, "Muokkaa jäsenyyttä");

    // The form starts from the saved values
    const typeSelect = sheet.getByLabel("Tyyppi");
    await expect(typeSelect).toHaveValue(membershipTypeId);
    await typeSelect.selectOption(alternateMembershipTypeId);
    await sheet.getByLabel("Edellyttää opiskelijastatusta").check();
    await sheet.getByRole("button", { name: "Tallenna" }).click();
    await expect(sheet).toBeHidden();

    // Both changes show when the membership is opened again
    await adminPage
      .getByRole("button", { name: /Ulkojäsen.*31\.7\.2033/ })
      .first()
      .click();
    const reopened = await waitForSheet(adminPage, "Muokkaa jäsenyyttä");
    await expect(reopened.getByLabel("Tyyppi")).toHaveValue(alternateMembershipTypeId);
    await expect(reopened.getByLabel("Edellyttää opiskelijastatusta")).toBeChecked();
  });

  test("can delete membership with no members", async ({ adminPage, db }) => {
    // Create a test membership with no members using a unique far-future year
    const testMembershipId = crypto.randomUUID();

    await db.insert(table.membership).values({
      id: testMembershipId,
      membershipTypeId,
      stripePriceId: null,
      startTime: new Date(2040, 7, 1),
      endTime: new Date(2041, 6, 31),
      requiresStudentVerification: false,
    });
    // Cleaned up if the delete fails
    testMembershipIds.push(testMembershipId);

    await adminPage.goto(route("/[locale=locale]/admin/memberships", { locale: "fi" }));
    await waitForHydration(adminPage);

    // Find and click our test membership (date display shows end year: 31.7.2041)
    const row = adminPage.getByRole("button", { name: /Varsinainen jäsen.*31\.7\.2041/ });
    await row.first().click();
    const sheet = await waitForSheet(adminPage, "Muokkaa jäsenyyttä");

    await sheet.getByRole("button", { name: "Poista" }).click();

    await expect(sheet).toBeHidden();
    await expect(adminPage.getByRole("heading", { name: "Jäsenyyskaudet" })).toBeVisible();
    await expect(row).toBeHidden();
  });
});
