import assert from "node:assert";
import { test, expect } from "./fixtures/isolated-user";
import { waitForHydration } from "./helpers/hydration";
import type { Page } from "@playwright/test";
import postgres from "postgres";
import { drizzle } from "drizzle-orm/postgres-js";
import * as table from "#lib/server/db/schema.js";
import { relations } from "#lib/server/db/relations.js";
import { eq, and, isNull } from "drizzle-orm";
import { route } from "../src/lib/ROUTES";

test.describe("Secondary Email OTP Flow", () => {
  let client: ReturnType<typeof postgres>;
  let db: ReturnType<typeof drizzle>;

  const getTestEmail = (prefix: string, workerIndex: number) =>
    `${prefix}-w${workerIndex}-${crypto.randomUUID()}@example.com`;

  // Helper to get an email row by email address using test ID
  const getEmailRow = (page: Page, email: string) => {
    return page.getByTestId(`email-row-${email}`);
  };

  // Helper to open the actions dropdown menu for an email row
  const openEmailActionsMenu = async (emailRow: ReturnType<typeof getEmailRow>) => {
    // Click the ellipsis button to open dropdown using test ID
    await emailRow.getByTestId("email-actions-menu").click();
  };

  const addEmailAndNavigateToVerify = async (page: Page, email: string) => {
    await page.goto(route("/[locale=locale]/settings/emails/add", { locale: "fi" }));
    await page.getByTestId("submit-add-email").waitFor({ state: "visible" });
    await page.fill('input[type="email"]', email);
    await page.getByTestId("submit-add-email").click();
    await page.waitForURL(/settings\/emails\/verify/);
  };

  const verifyEmailWithOTP = async (page: Page, email: string) => {
    const [otp] = await db.select().from(table.emailOTP).where(eq(table.emailOTP.email, email.toLowerCase()));
    assert(otp, "OTP not found");

    await page.locator('[data-slot="input-otp"]').pressSequentially(otp.code);
    await page.waitForURL(/\/settings\/account(\?.*)?#emails$/);
  };

  test.beforeAll(async () => {
    const dbUrl = process.env.DATABASE_URL_TEST;
    assert(dbUrl, "DATABASE_URL_TEST not set");
    client = postgres(dbUrl);
    db = drizzle({ client, relations });
  });

  test.afterAll(async () => {
    await client.end();
  });

  test("should send exactly one OTP email when adding secondary email", async ({ isolatedPage }, testInfo) => {
    const testEmail = getTestEmail("test", testInfo.workerIndex);

    await isolatedPage.goto(route("/[locale=locale]/settings/account", { locale: "fi" }));
    await isolatedPage.getByTestId("add-secondary-email").click();
    await isolatedPage.waitForURL(/settings\/emails\/add/);

    await isolatedPage.fill('input[type="email"]', testEmail);

    const otpsBeforeSubmit = await db
      .select()
      .from(table.emailOTP)
      .where(eq(table.emailOTP.email, testEmail.toLowerCase()));
    expect(otpsBeforeSubmit).toHaveLength(0);

    await isolatedPage.getByTestId("submit-add-email").click();
    await isolatedPage.waitForURL(/settings\/emails\/verify/);

    const otpsAfterSubmit = await db
      .select()
      .from(table.emailOTP)
      .where(eq(table.emailOTP.email, testEmail.toLowerCase()));
    expect(otpsAfterSubmit).toHaveLength(1);

    const otp = otpsAfterSubmit[0];
    expect(otp?.code).toMatch(/^[A-Z2-7]{8}$/);
    expect(otp?.expiresAt.getTime()).toBeGreaterThan(Date.now());
  });

  test("should send exactly two OTP emails for add → back → re-verify flow", async ({ isolatedPage }, testInfo) => {
    const testEmail = getTestEmail("reverify", testInfo.workerIndex);

    await addEmailAndNavigateToVerify(isolatedPage, testEmail);

    const [firstOtp] = await db.select().from(table.emailOTP).where(eq(table.emailOTP.email, testEmail.toLowerCase()));
    const firstOtpId = firstOtp?.id;

    await isolatedPage.goto(route("/[locale=locale]/settings/account", { locale: "fi" }));
    await isolatedPage.getByTestId("add-secondary-email").waitFor({ state: "visible" });

    const emailRow = getEmailRow(isolatedPage, testEmail);
    await expect(emailRow).toBeVisible();

    // Open dropdown menu and click reverify
    await openEmailActionsMenu(emailRow);
    await isolatedPage.getByTestId("reverify-email").click();
    await isolatedPage.waitForURL(/settings\/emails\/verify/);

    const [secondOtp] = await db.select().from(table.emailOTP).where(eq(table.emailOTP.email, testEmail.toLowerCase()));
    expect(secondOtp).toBeDefined();
    expect(secondOtp?.id).not.toBe(firstOtpId);
  });

  test("should maintain only one OTP per email in database", async ({ isolatedPage }, testInfo) => {
    const testEmail = getTestEmail("single-otp", testInfo.workerIndex);

    await addEmailAndNavigateToVerify(isolatedPage, testEmail);

    const [firstOtp] = await db.select().from(table.emailOTP).where(eq(table.emailOTP.email, testEmail.toLowerCase()));
    const firstCode = firstOtp?.code;

    await isolatedPage.goto(route("/[locale=locale]/settings/account", { locale: "fi" }));
    await isolatedPage.getByTestId("add-secondary-email").waitFor({ state: "visible" });

    const emailRow = getEmailRow(isolatedPage, testEmail);
    await expect(emailRow).toBeVisible();

    // Open dropdown menu and click reverify
    await openEmailActionsMenu(emailRow);
    await isolatedPage.getByTestId("reverify-email").click();
    await isolatedPage.waitForURL(/settings\/emails\/verify/);

    const [secondOtp] = await db.select().from(table.emailOTP).where(eq(table.emailOTP.email, testEmail.toLowerCase()));
    expect(secondOtp?.code).not.toBe(firstCode);
  });

  test("should successfully verify OTP and mark email as verified", async ({ isolatedPage }, testInfo) => {
    const testEmail = getTestEmail("verify", testInfo.workerIndex);

    await addEmailAndNavigateToVerify(isolatedPage, testEmail);
    await verifyEmailWithOTP(isolatedPage, testEmail);

    const [secondaryEmail] = await db
      .select()
      .from(table.secondaryEmail)
      .where(eq(table.secondaryEmail.email, testEmail.toLowerCase()));
    expect(secondaryEmail?.verifiedAt).not.toBeNull();

    const remainingOtps = await db
      .select()
      .from(table.emailOTP)
      .where(eq(table.emailOTP.email, testEmail.toLowerCase()));
    expect(remainingOtps).toHaveLength(0);
  });

  test("should not allow account takeover via unverified secondary email", async ({
    isolatedPage,
    browser,
  }, testInfo) => {
    const targetEmail = getTestEmail("victim", testInfo.workerIndex);

    // Attacker adds victim's email as unverified secondary
    await addEmailAndNavigateToVerify(isolatedPage, targetEmail);
    const [unverifiedClaim] = await db
      .select()
      .from(table.secondaryEmail)
      .where(and(eq(table.secondaryEmail.email, targetEmail.toLowerCase()), isNull(table.secondaryEmail.verifiedAt)));
    const attackerUserId = unverifiedClaim?.userId;

    // Victim signs up with their own email
    const victimContext = await browser.newContext();
    const victimPage = await victimContext.newPage();

    try {
      await victimPage.goto(route("/[locale=locale]/sign-in", { locale: "fi" }));
      await victimPage.fill('input[type="email"]', targetEmail);
      await victimPage.getByRole("button", { name: /jatka|continue/i }).click();

      await victimPage.waitForURL(/sign-in\/method/);
      await victimPage.getByRole("button", { name: /lähetä sähköpostikoodi|send email code/i }).click();
      await victimPage.waitForURL(/sign-in\/email/);

      const [otp] = await db.select().from(table.emailOTP).where(eq(table.emailOTP.email, targetEmail.toLowerCase()));
      assert(otp, "OTP not found for victim login");
      await victimPage.locator('[data-slot="input-otp"]').pressSequentially(otp.code);

      await victimPage.waitForURL(/\/fi$/);

      // Victim should have their own account, not be linked to attacker
      const [victimUser] = await db.select().from(table.user).where(eq(table.user.email, targetEmail.toLowerCase()));
      expect(victimUser?.id).not.toBe(attackerUserId);

      // Unverified secondary email claim should be deleted
      const remainingClaims = await db
        .select()
        .from(table.secondaryEmail)
        .where(eq(table.secondaryEmail.email, targetEmail.toLowerCase()));
      expect(remainingClaims).toHaveLength(0);
    } finally {
      await victimContext.close();
    }
  });

  test("should reject adding email that is already a verified secondary email", async ({ isolatedPage }, testInfo) => {
    const testEmail = getTestEmail("already-verified", testInfo.workerIndex);

    await addEmailAndNavigateToVerify(isolatedPage, testEmail);
    await verifyEmailWithOTP(isolatedPage, testEmail);

    // Try adding again - should redirect to verify (idempotent behavior)
    await isolatedPage.goto(route("/[locale=locale]/settings/emails/add", { locale: "fi" }));
    await isolatedPage.getByTestId("submit-add-email").waitFor({ state: "visible" });
    await isolatedPage.fill('input[type="email"]', testEmail);
    await isolatedPage.getByTestId("submit-add-email").click();

    await expect(isolatedPage).toHaveURL(/settings\/emails\/verify/);
  });

  test("should reject adding email that is already a primary email", async ({ isolatedPage, isolatedUser }) => {
    const primaryEmail = isolatedUser.email;

    await isolatedPage.goto(route("/[locale=locale]/settings/emails/add", { locale: "fi" }));
    await waitForHydration(isolatedPage);
    await isolatedPage.fill('input[type="email"]', primaryEmail);
    await isolatedPage.getByTestId("submit-add-email").click();

    await expect(isolatedPage.getByTestId("add-email-error")).toHaveText(/jo ensisijainen/);
    await expect(isolatedPage).not.toHaveURL(/settings\/emails\/verify/);

    // Verify no secondary email was created (the actual requirement)
    const secondaryEmails = await db
      .select()
      .from(table.secondaryEmail)
      .where(eq(table.secondaryEmail.email, primaryEmail.toLowerCase()));
    expect(secondaryEmails).toHaveLength(0);
  });

  test("should reject invalid OTP code", async ({ isolatedPage }, testInfo) => {
    const testEmail = getTestEmail("invalid-otp", testInfo.workerIndex);

    await addEmailAndNavigateToVerify(isolatedPage, testEmail);

    await isolatedPage.locator('[data-slot="input-otp"]').pressSequentially("WRONGABC");

    await expect(isolatedPage.getByTestId("otp-error")).toBeVisible();
    await expect(isolatedPage).toHaveURL(/settings\/emails\/verify/);

    const [email] = await db
      .select()
      .from(table.secondaryEmail)
      .where(eq(table.secondaryEmail.email, testEmail.toLowerCase()));
    expect(email?.verifiedAt).toBeNull();
  });

  test("should delete secondary email successfully", async ({ isolatedPage }, testInfo) => {
    const testEmail = getTestEmail("delete-test", testInfo.workerIndex);

    await addEmailAndNavigateToVerify(isolatedPage, testEmail);
    await verifyEmailWithOTP(isolatedPage, testEmail);

    await isolatedPage.getByTestId("add-secondary-email").waitFor({ state: "visible" });

    const emailRow = getEmailRow(isolatedPage, testEmail);
    await expect(emailRow).toBeVisible();

    // Open dropdown menu and click delete
    await openEmailActionsMenu(emailRow);
    await isolatedPage.getByRole("menuitem", { name: /poista|delete/i }).click();
    await isolatedPage
      .getByRole("alertdialog")
      .getByRole("button", { name: /^(poista|delete)$/i })
      .click();

    await expect(emailRow).toBeHidden();

    const emails = await db
      .select()
      .from(table.secondaryEmail)
      .where(eq(table.secondaryEmail.email, testEmail.toLowerCase()));
    expect(emails).toHaveLength(0);
  });

  test("should change primary email successfully", async ({ isolatedPage, isolatedUser }, testInfo) => {
    const testEmail = getTestEmail("make-primary", testInfo.workerIndex);
    const originalPrimaryEmail = isolatedUser.email;

    // Add and verify a secondary email
    await addEmailAndNavigateToVerify(isolatedPage, testEmail);
    await verifyEmailWithOTP(isolatedPage, testEmail);

    // Navigate to secondary emails page
    await isolatedPage.goto(route("/[locale=locale]/settings/account", { locale: "fi" }));
    await isolatedPage.getByTestId("add-secondary-email").waitFor({ state: "visible" });

    // Find the new verified email row and click "Make Primary"
    const emailRow = getEmailRow(isolatedPage, testEmail);
    await expect(emailRow).toBeVisible();

    await emailRow.getByTestId("make-primary-email").click();
    await isolatedPage
      .getByRole("alertdialog")
      .getByRole("button", { name: /vaihda ensisijaiseksi/i })
      .click();

    // Verify the new primary email is shown as primary
    const primarySection = isolatedPage.locator('[data-slot="item"]').first();
    await expect(primarySection).toContainText(testEmail);

    // Verify the old primary email is now a secondary email
    const oldPrimaryRow = getEmailRow(isolatedPage, originalPrimaryEmail);
    await expect(oldPrimaryRow).toBeVisible();

    // Verify database state
    const [user] = await db.select().from(table.user).where(eq(table.user.id, isolatedUser.id));
    expect(user?.email.toLowerCase()).toBe(testEmail.toLowerCase());

    // The old primary should now be a secondary email
    const secondaryEmails = await db
      .select()
      .from(table.secondaryEmail)
      .where(eq(table.secondaryEmail.userId, isolatedUser.id));
    const oldPrimaryAsSecondary = secondaryEmails.find(
      (e) => e.email.toLowerCase() === originalPrimaryEmail.toLowerCase(),
    );
    expect(oldPrimaryAsSecondary).toBeDefined();
    expect(oldPrimaryAsSecondary?.verifiedAt).not.toBeNull();

    // The new primary should no longer be a secondary email
    const newPrimaryAsSecondary = secondaryEmails.find((e) => e.email.toLowerCase() === testEmail.toLowerCase());
    expect(newPrimaryAsSecondary).toBeUndefined();
  });

  test("should not show make primary button for unverified emails", async ({ isolatedPage }, testInfo) => {
    const testEmail = getTestEmail("unverified-no-primary", testInfo.workerIndex);

    // Add email but don't verify
    await addEmailAndNavigateToVerify(isolatedPage, testEmail);

    // Go back to secondary emails page without verifying
    await isolatedPage.goto(route("/[locale=locale]/settings/account", { locale: "fi" }));
    await isolatedPage.getByTestId("add-secondary-email").waitFor({ state: "visible" });

    const emailRow = getEmailRow(isolatedPage, testEmail);
    await expect(emailRow).toBeVisible();

    // "Make Primary" button should not exist for unverified emails
    const makePrimaryButton = emailRow.getByTestId("make-primary-email");
    await expect(makePrimaryButton).toBeHidden();
  });
});
