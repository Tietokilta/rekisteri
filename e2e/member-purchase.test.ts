import assert from "node:assert";
import { test, expect } from "./fixtures/db";
import * as table from "#lib/server/db/schema.js";
import type { Schema } from "../src/lib/server/db";
import { eq, isNotNull, and, gt } from "drizzle-orm";
import { route } from "../src/lib/ROUTES";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type { Page } from "@playwright/test";
import { waitForHydration } from "./helpers/hydration";

test.describe("Member Purchase Flow", () => {
  // Track test members for cleanup
  let testMemberIds: string[] = [];

  test.beforeEach(async ({ db, adminUser }) => {
    // Ensure admin user has a complete profile (required for /new page)
    // Use .returning() to verify the update actually worked
    const result = await db
      .update(table.user)
      .set({
        firstNames: "Test",
        lastName: "Admin",
        homeMunicipality: "Espoo",
      })
      .where(eq(table.user.id, adminUser.id))
      .returning({ id: table.user.id });

    if (result.length === 0) {
      throw new Error(
        `beforeEach: Failed to update user profile. User ${adminUser.id} not found in database. ` +
          `This usually means the global-setup did not seed the database correctly.`,
      );
    }
  });

  test.afterEach(async ({ db }) => {
    // Clean up test members
    for (const id of testMemberIds) {
      await db.delete(table.member).where(eq(table.member.id, id));
    }
    testMemberIds = [];
  });

  // Helper to get a membership with Stripe price ID
  async function getMembershipWithStripePrice(db: PostgresJsDatabase<Schema>) {
    const [membership] = await db
      .select()
      .from(table.membership)
      .where(and(isNotNull(table.membership.stripePriceId), gt(table.membership.endTime, new Date())))
      .limit(1);
    assert(membership, "No membership with Stripe price found");
    return membership;
  }

  // Helper to navigate to /new and verify the membership form is visible
  // Fails with a clear error if ProfileIncompleteCard is shown instead
  async function gotoNewMembershipPage(page: Page) {
    await page.goto(route("/[locale=locale]/new", { locale: "fi" }));
    await waitForHydration(page);

    // Check if ProfileIncompleteCard is visible (indicates profile is incomplete)
    const profileIncomplete = page.getByText("Täydennä profiilisi");
    const isProfileIncomplete = await profileIncomplete.isVisible();

    if (isProfileIncomplete) {
      throw new Error(
        "ProfileIncompleteCard is visible - the user profile is incomplete. " +
          "The beforeEach hook should have set firstNames, lastName, and homeMunicipality. " +
          "This indicates a database sync issue between the test and the server.",
      );
    }

    // Wait for the membership purchase button to be visible (more reliable than form element)
    await expect(page.getByRole("button", { name: "Osta jäsenyys" })).toBeVisible();
  }

  test("shows 'Complete Payment' button for awaiting_payment status", async ({ adminPage, adminUser, db }) => {
    const membership = await getMembershipWithStripePrice(db);

    // Create an awaiting_payment member for the test user
    const testMemberId = crypto.randomUUID();
    await db.insert(table.member).values({
      id: testMemberId,
      userId: adminUser.id,
      membershipId: membership.id,
      status: "awaiting_payment",
      stripeSessionId: "test_session_" + testMemberId,
    });
    testMemberIds.push(testMemberId);

    // Navigate to home page
    await adminPage.goto(route("/[locale=locale]", { locale: "fi" }));
    await waitForHydration(adminPage);

    // Verify the "Complete Payment" / "Jatka maksua" button is visible
    await expect(adminPage.getByRole("button", { name: "Jatka maksua" })).toBeVisible();

    // Verify the "New" button is NOT visible when awaiting_payment
    await expect(adminPage.getByRole("link", { name: /Osta uusi|Uusi jäsenyys|Hanki jäsenyys/i })).toBeHidden();
  });

  test("allows repurchasing rejected membership", async ({ adminPage, adminUser, db }) => {
    const membership = await getMembershipWithStripePrice(db);

    // Create a rejected member for the test user
    const testMemberId = crypto.randomUUID();
    await db.insert(table.member).values({
      id: testMemberId,
      userId: adminUser.id,
      membershipId: membership.id,
      status: "rejected",
      stripeSessionId: null,
    });
    testMemberIds.push(testMemberId);

    // Navigate to new membership page and verify form is visible
    await gotoNewMembershipPage(adminPage);

    // The rejected membership should be available to repurchase
    // Look for a radio button for that membership type
    const membershipRadio = adminPage.getByRole("radio");
    await expect(membershipRadio.first()).toBeVisible();
  });

  test("allows repurchasing resigned membership", async ({ adminPage, adminUser, db }) => {
    const membership = await getMembershipWithStripePrice(db);

    // Create a resigned member for the test user
    const testMemberId = crypto.randomUUID();
    await db.insert(table.member).values({
      id: testMemberId,
      userId: adminUser.id,
      membershipId: membership.id,
      status: "resigned",
      stripeSessionId: null,
    });
    testMemberIds.push(testMemberId);

    // Navigate to new membership page and verify form is visible
    await gotoNewMembershipPage(adminPage);

    // The resigned membership should be available to repurchase
    const membershipRadio = adminPage.getByRole("radio");
    await expect(membershipRadio.first()).toBeVisible();
  });

  test("blocks repurchasing active membership", async ({ adminPage, adminUser, db }) => {
    const membership = await getMembershipWithStripePrice(db);

    // First, clean up any existing members for this user to ensure test isolation
    await db.delete(table.member).where(eq(table.member.userId, adminUser.id));

    // Create an active member for the test user
    const testMemberId = crypto.randomUUID();
    await db.insert(table.member).values({
      id: testMemberId,
      userId: adminUser.id,
      membershipId: membership.id,
      status: "active",
      stripeSessionId: null,
    });
    testMemberIds.push(testMemberId);

    // Navigate to new membership page and verify form is visible
    await gotoNewMembershipPage(adminPage);

    // The active membership should be filtered out - verify no radio button exists for it
    // Radio buttons have the membership ID as their value
    const activeRadio = adminPage.locator(`input[type="radio"][value="${membership.id}"]`);
    await expect(activeRadio).toBeHidden();
  });

  test("shows status badge correctly on home page", async ({ adminPage, adminUser, db }) => {
    const membership = await getMembershipWithStripePrice(db);

    // Create an awaiting_approval member
    const testMemberId = crypto.randomUUID();
    await db.insert(table.member).values({
      id: testMemberId,
      userId: adminUser.id,
      membershipId: membership.id,
      status: "awaiting_approval",
      stripeSessionId: "test_session_" + testMemberId,
    });
    testMemberIds.push(testMemberId);

    // Navigate to home page
    await adminPage.goto(route("/[locale=locale]", { locale: "fi" }));
    await waitForHydration(adminPage);

    // Verify the awaiting approval badge/status is visible
    await expect(adminPage.getByText("Odottaa hyväksyntää")).toBeVisible();
  });

  test("home page shows 'Renew membership' for resigned membership", async ({ adminPage, adminUser, db }) => {
    const membership = await getMembershipWithStripePrice(db);

    // Create a resigned member for the test user
    const testMemberId = crypto.randomUUID();
    await db.insert(table.member).values({
      id: testMemberId,
      userId: adminUser.id,
      membershipId: membership.id,
      status: "resigned",
      stripeSessionId: null,
    });
    testMemberIds.push(testMemberId);

    // Navigate to home page
    await adminPage.goto(route("/[locale=locale]", { locale: "fi" }));
    await waitForHydration(adminPage);

    // Verify the "Renew membership" / "Uusi jäsenyys" button is visible
    await expect(adminPage.getByRole("link", { name: "Uusi jäsenyys" })).toBeVisible();
  });
});
