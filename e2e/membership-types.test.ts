import { test, expect } from "./fixtures/db";
import * as table from "#lib/server/db/schema.js";
import { eq } from "drizzle-orm";
import { route } from "../src/lib/ROUTES";
import { waitForHydration } from "./helpers/hydration";
import { waitForSheet } from "./helpers/sheet";

// Refusing duplicate IDs and deleting a type in use are tested in
// tests/integration/membership-admin.test.ts; here the UI only hides the delete button.
test.describe("Membership Types Admin", () => {
  // Track test membership types for cleanup
  let testMembershipTypeIds: string[] = [];

  test.afterEach(async ({ db }) => {
    // Clean up test membership types
    for (const id of testMembershipTypeIds) {
      await db.delete(table.membershipType).where(eq(table.membershipType.id, id));
    }
    testMembershipTypeIds = [];
  });

  test("can create a new membership type", async ({ adminPage }) => {
    const testId = `test-type-${crypto.randomUUID().slice(0, 8)}`;
    testMembershipTypeIds.push(testId);

    await adminPage.goto(route("/[locale=locale]/admin/membership-types", { locale: "fi" }));
    await waitForHydration(adminPage);

    // Click create button
    await adminPage.getByRole("button", { name: "Luo uusi tyyppi" }).click();

    // Fill in the form
    await adminPage.getByLabel("Tunniste").fill(testId);
    await adminPage.getByLabel("Nimi (suomeksi)").fill("Testityyppi");
    await adminPage.getByLabel("Nimi (englanniksi)").fill("Test type");
    await adminPage.getByLabel("Kuvaus (suomeksi, valinnainen)").fill("Testiä varten");
    await adminPage.getByLabel("Kuvaus (englanniksi, valinnainen)").fill("For testing");

    // Submit the form
    await adminPage.getByRole("button", { name: "Luo", exact: true }).click();

    // Wait for the sheet to close
    await expect(adminPage.getByLabel("Tunniste")).toBeHidden();

    // Verify the new type appears in the UI
    await expect(adminPage.getByRole("button", { name: /Testityyppi/ })).toBeVisible();
  });

  test("can update membership type name", async ({ adminPage, db }) => {
    // Create a test membership type
    const testId = `test-update-${crypto.randomUUID().slice(0, 8)}`;
    const oldName = `Vanha nimi ${testId}`;
    const newName = `Uusi nimi ${testId}`;
    await db.insert(table.membershipType).values({
      id: testId,
      name: { fi: oldName, en: "Old name" },
      description: null,
    });
    testMembershipTypeIds.push(testId);

    await adminPage.goto(route("/[locale=locale]/admin/membership-types", { locale: "fi" }));
    await waitForHydration(adminPage);

    // Click the test membership type
    await adminPage.getByRole("button", { name: oldName }).click();
    const sheet = await waitForSheet(adminPage, "Muokkaa jäsenyystyyppiä");

    // The form starts from the saved values, and the ID can't be changed
    const idField = sheet.getByLabel("Tunniste");
    await expect(idField).toHaveValue(testId);
    await expect(idField).toBeDisabled();
    await expect(sheet.getByLabel("Nimi (englanniksi)")).toHaveValue("Old name");
    await expect(sheet.getByLabel("Nimi (suomeksi)")).toHaveValue(oldName);

    await sheet.getByLabel("Nimi (suomeksi)").fill(newName);
    await sheet.getByRole("button", { name: "Tallenna" }).click();
    await expect(sheet).toBeHidden();

    // Verify the updated name appears in the UI
    await expect(adminPage.getByRole("button", { name: newName })).toBeVisible();
    await expect(adminPage.getByRole("button", { name: oldName })).toBeHidden();
  });

  test("can delete membership type with no memberships", async ({ adminPage, db }) => {
    // Create a test membership type with no memberships
    const testId = `test-delete-${crypto.randomUUID().slice(0, 8)}`;
    const uniqueName = `Poistettava ${testId}`;
    await db.insert(table.membershipType).values({
      id: testId,
      name: { fi: uniqueName, en: "To delete" },
      description: null,
    });
    // Don't add to cleanup array since we're testing delete

    await adminPage.goto(route("/[locale=locale]/admin/membership-types", { locale: "fi" }));
    await waitForHydration(adminPage);

    // Click the test membership type (use unique name to avoid collision with leftover data)
    await adminPage.getByRole("button", { name: new RegExp(testId) }).click();

    // Wait for the sheet to open
    await expect(adminPage.getByRole("heading", { name: "Muokkaa jäsenyystyyppiä" })).toBeVisible();

    // Click delete button
    await adminPage.getByRole("button", { name: "Poista" }).click();

    // Wait for the sheet to close
    await expect(adminPage.getByRole("heading", { name: "Muokkaa jäsenyystyyppiä" })).toBeHidden();

    // Verify the membership type no longer appears in the UI
    await expect(adminPage.getByRole("button", { name: new RegExp(testId) })).toBeHidden();
  });

  test("cannot delete membership type with memberships", async ({ adminPage }) => {
    await adminPage.goto(route("/[locale=locale]/admin/membership-types", { locale: "fi" }));
    await waitForHydration(adminPage);

    // Click an existing membership type from seed data that has memberships
    await adminPage.getByRole("button", { name: /Varsinainen jäsen/ }).click();

    // Wait for the sheet to open
    await expect(adminPage.getByRole("heading", { name: "Muokkaa jäsenyystyyppiä" })).toBeVisible();

    // Verify delete button is not present (only shown when membershipCount === 0)
    await expect(adminPage.getByRole("button", { name: "Poista" })).toBeHidden();

    // Verify the "cannot delete" message is shown
    await expect(adminPage.getByText("Jäsenyystyyppiä ei voi poistaa")).toBeVisible();
  });
});
