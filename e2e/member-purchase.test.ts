import assert from "node:assert";
import { test, expect } from "./fixtures/isolated-user";
import * as table from "#lib/server/db/schema.js";
import type { Schema } from "../src/lib/server/db";
import { eq, isNotNull, and, gt } from "drizzle-orm";
import { route } from "../src/lib/ROUTES";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { waitForHydration } from "./helpers/hydration";

test.describe("Member Purchase Flow", () => {
  // Track test members for cleanup
  let testMemberIds: string[] = [];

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

  test("shows 'Complete Payment' button for awaiting_payment status", async ({ isolatedPage, isolatedUser, db }) => {
    const membership = await getMembershipWithStripePrice(db);

    // Create an awaiting_payment member for the test user
    const testMemberId = crypto.randomUUID();
    await db.insert(table.member).values({
      id: testMemberId,
      userId: isolatedUser.id,
      membershipId: membership.id,
      status: "awaiting_payment",
      stripeSessionId: "test_session_" + testMemberId,
    });
    testMemberIds.push(testMemberId);

    // Navigate to home page
    await isolatedPage.goto(route("/[locale=locale]", { locale: "fi" }));
    await waitForHydration(isolatedPage);

    // Verify the "Complete Payment" / "Jatka maksua" button is visible
    await expect(isolatedPage.getByRole("button", { name: "Jatka maksua" })).toBeVisible();

    // Verify the "New" button is NOT visible when awaiting_payment
    await expect(isolatedPage.getByRole("link", { name: /Osta uusi|Uusi jäsenyys|Hanki jäsenyys/i })).toBeHidden();
  });

  test("shows status badge correctly on home page", async ({ isolatedPage, isolatedUser, db }) => {
    const membership = await getMembershipWithStripePrice(db);

    // Create an awaiting_approval member
    const testMemberId = crypto.randomUUID();
    await db.insert(table.member).values({
      id: testMemberId,
      userId: isolatedUser.id,
      membershipId: membership.id,
      status: "awaiting_approval",
      stripeSessionId: "test_session_" + testMemberId,
    });
    testMemberIds.push(testMemberId);

    // Navigate to home page
    await isolatedPage.goto(route("/[locale=locale]", { locale: "fi" }));
    await waitForHydration(isolatedPage);

    // Verify the awaiting approval badge/status is visible
    await expect(isolatedPage.getByText("Odottaa hyväksyntää")).toBeVisible();
  });

  test("home page shows 'Renew membership' for resigned membership", async ({ isolatedPage, isolatedUser, db }) => {
    const membership = await getMembershipWithStripePrice(db);

    // Create a resigned member for the test user
    const testMemberId = crypto.randomUUID();
    await db.insert(table.member).values({
      id: testMemberId,
      userId: isolatedUser.id,
      membershipId: membership.id,
      status: "resigned",
      stripeSessionId: null,
    });
    testMemberIds.push(testMemberId);

    // Navigate to home page
    await isolatedPage.goto(route("/[locale=locale]", { locale: "fi" }));
    await waitForHydration(isolatedPage);

    // Verify the "Renew membership" / "Uusi jäsenyys" button is visible
    await expect(isolatedPage.getByRole("link", { name: "Uusi jäsenyys" })).toBeVisible();
  });
});
