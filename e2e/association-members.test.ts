import assert from "node:assert";
import { test, expect } from "./fixtures/db";
import { route } from "../src/lib/ROUTES";
import * as table from "#lib/server/db/schema.js";
import { eq } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type { relations } from "../src/lib/server/db/relations";
import { waitForHydration } from "./helpers/hydration";
import { waitForSheet } from "./helpers/sheet";

/**
 * E2E tests for association (yhteisö) member functionality.
 *
 * Tests the admin UI for:
 * - Creating association members via the "Add member" form
 * - Creating person members via the "Add member" form
 * - Finding the new member in the members table
 */

/**
 * A membership from the seed data. The add-member dropdown lists every membership, newest first, and
 * other test files add and remove far-future memberships while this one runs in parallel, so picking
 * an option by position could pick one that is deleted before the form is submitted. The unique
 * (type, start time) index means no other test can create or remove this one.
 */
async function seededMembershipId(db: PostgresJsDatabase<typeof relations>) {
  const now = new Date();
  const membershipYear = now.getMonth() >= 7 ? now.getFullYear() : now.getFullYear() - 1;
  const membership = await db.query.membership.findFirst({
    where: { membershipTypeId: "varsinainen-jasen", startTime: { eq: new Date(`${membershipYear - 1}-08-01`) } },
  });
  assert(membership, "Seeded membership not found");
  return membership.id;
}

test.describe("Association members", () => {
  const createdMemberIds: string[] = [];
  const createdUserIds: string[] = [];

  test.afterEach(async ({ db }) => {
    // Clean up members created during tests
    for (const id of createdMemberIds) {
      await db.delete(table.member).where(eq(table.member.id, id));
    }
    createdMemberIds.length = 0;

    for (const id of createdUserIds) {
      await db.delete(table.user).where(eq(table.user.id, id));
    }
    createdUserIds.length = 0;
  });

  test("can create an association member via the admin form", async ({ adminPage, db }) => {
    const orgName = `Test Association ${crypto.randomUUID().slice(0, 8)} ry`;

    await adminPage.goto(route("/[locale=locale]/admin/members", { locale: "fi" }));
    await waitForHydration(adminPage);

    // Open the "Add member" sheet
    await adminPage.getByRole("button", { name: "Lisää jäsen" }).click();
    await waitForSheet(adminPage, "Lisää jäsen");

    // Switch to association mode
    await adminPage.getByTestId("member-type-association").click();

    // Fill in organization name
    await adminPage.getByLabel(/Yhdistyksen nimi/).fill(orgName);

    // Select a membership
    await adminPage.locator("#create-member-membership").selectOption(await seededMembershipId(db));

    // Submit the form
    await adminPage.getByRole("button", { name: "Luo" }).click();

    // Wait for success toast
    await expect(adminPage.getByText("Jäsen lisätty onnistuneesti")).toBeVisible({ timeout: 10_000 });

    // The form refreshes the page data, so the new member shows up in the table
    await adminPage.getByPlaceholder(/Hae/).fill(orgName.slice(0, 15));
    await expect(adminPage.getByText(orgName)).toBeVisible();

    // Track for cleanup

    const member = await db.query.member.findFirst({
      where: { organizationName: orgName },
    });
    assert(member, "Created member not found");
    createdMemberIds.push(member.id);
  });

  test("can create a person member via the admin form", async ({ adminPage, db }) => {
    const uniqueId = crypto.randomUUID().slice(0, 8);
    const email = `test-person-${uniqueId}@example.com`;
    const firstNames = `TestFirst${uniqueId}`;
    const lastName = `TestLast${uniqueId}`;

    await adminPage.goto(route("/[locale=locale]/admin/members", { locale: "fi" }));
    await waitForHydration(adminPage);

    // Open the "Add member" sheet
    await adminPage.getByRole("button", { name: "Lisää jäsen" }).click();
    await waitForSheet(adminPage, "Lisää jäsen");

    // Person mode should be the default
    await expect(adminPage.getByLabel(/Sähköposti/)).toBeVisible();

    // Fill in person details
    await adminPage.getByLabel(/Sähköposti/).fill(email);
    await adminPage.getByLabel(/Etunimet/).fill(firstNames);
    await adminPage.getByLabel(/Sukunimi/).fill(lastName);

    // Select a membership
    await adminPage.locator("#create-member-membership").selectOption(await seededMembershipId(db));

    // Submit
    await adminPage.getByRole("button", { name: "Luo" }).click();

    // Wait for success
    await expect(adminPage.getByText("Jäsen lisätty onnistuneesti")).toBeVisible({ timeout: 10_000 });

    // The form refreshes the page data, so the new member shows up in the table
    await adminPage.getByPlaceholder(/Hae/).fill(firstNames);
    await expect(adminPage.getByText(firstNames)).toBeVisible();

    // Track for cleanup

    const user = await db.query.user.findFirst({
      where: { email: email },
    });
    assert(user, "Created user not found");
    createdUserIds.push(user.id);

    const member = await db.query.member.findFirst({
      where: { userId: user.id },
    });
    assert(member, "Created member not found");
    createdMemberIds.push(member.id);
  });
});
