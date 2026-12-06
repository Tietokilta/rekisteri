import assert from "node:assert";
import { test, expect } from "./fixtures/isolated-user";
import { waitForHydration } from "./helpers/hydration";
import { createUnverifiedSecondaryEmail, createVerifiedSecondaryEmail } from "./helpers/secondary-email";
import type { Page } from "@playwright/test";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import * as table from "#lib/server/db/schema.js";
import { eq } from "drizzle-orm";
import { route } from "../src/lib/ROUTES";
import type { Schema } from "../src/lib/server/db";

// Codes, limits and the add/verify/delete/make-primary rules are tested in tests/integration/secondary-email.test.ts
test.describe("Secondary Email OTP Flow", () => {
  const getTestEmail = (prefix: string) => `${prefix}-${crypto.randomUUID()}@example.com`;

  const getEmailRow = (page: Page, email: string) => page.getByTestId(`email-row-${email}`);

  const addEmailAndNavigateToVerify = async (page: Page, email: string) => {
    await page.goto(route("/[locale=locale]/settings/emails/add", { locale: "fi" }));
    await page.fill('input[type="email"]', email);
    await page.getByTestId("submit-add-email").click();
    await page.waitForURL(/settings\/emails\/verify/);
  };

  const enterCode = async (page: Page, db: PostgresJsDatabase<Schema>, email: string) => {
    const [otp] = await db.select().from(table.emailOTP).where(eq(table.emailOTP.email, email.toLowerCase()));
    assert(otp, "OTP not found");
    await page.getByTestId("otp-input").pressSequentially(otp.code);
  };

  test("adding an email and entering the code verifies it", async ({ isolatedPage, db }) => {
    const testEmail = getTestEmail("verify");

    await addEmailAndNavigateToVerify(isolatedPage, testEmail);
    await enterCode(isolatedPage, db, testEmail);

    await isolatedPage.waitForURL(/\/settings\/account(\?.*)?#emails$/);
    await expect(getEmailRow(isolatedPage, testEmail)).toContainText("Vahvistettu");
  });

  test("re-verifying an unverified email sends a new code that verifies it", async ({
    isolatedPage,
    isolatedUser,
    db,
  }) => {
    const testEmail = getTestEmail("reverify");
    await createUnverifiedSecondaryEmail(db, isolatedUser.id, testEmail);

    await isolatedPage.goto(route("/[locale=locale]/settings/account", { locale: "fi" }));
    await waitForHydration(isolatedPage);
    const emailRow = getEmailRow(isolatedPage, testEmail);
    await expect(emailRow).toContainText("Vahvistamaton");
    await emailRow.getByTestId("email-actions-menu").click();
    await isolatedPage.getByTestId("reverify-email").click();
    await isolatedPage.waitForURL(/settings\/emails\/verify/);

    await enterCode(isolatedPage, db, testEmail);
    await isolatedPage.waitForURL(/\/settings\/account(\?.*)?#emails$/);
    await expect(emailRow).toContainText("Vahvistettu");
  });

  test("should reject adding email that is already a primary email", async ({ isolatedPage, isolatedUser }) => {
    await isolatedPage.goto(route("/[locale=locale]/settings/emails/add", { locale: "fi" }));
    await waitForHydration(isolatedPage);
    await isolatedPage.fill('input[type="email"]', isolatedUser.email);
    await isolatedPage.getByTestId("submit-add-email").click();

    await expect(isolatedPage.getByTestId("add-email-error")).toHaveText(/jo ensisijainen/);
  });

  test("should reject invalid OTP code", async ({ isolatedPage }) => {
    await addEmailAndNavigateToVerify(isolatedPage, getTestEmail("invalid-otp"));

    await isolatedPage.getByTestId("otp-input").pressSequentially("WRONGABC");

    await expect(isolatedPage.getByTestId("otp-error")).toBeVisible();
    await expect(isolatedPage).toHaveURL(/settings\/emails\/verify/);
  });

  test("should change primary email successfully, only to a verified email", async ({
    isolatedPage,
    isolatedUser,
    db,
  }) => {
    const testEmail = getTestEmail("make-primary");
    const unverifiedEmail = getTestEmail("unverified-no-primary");
    await createVerifiedSecondaryEmail(db, isolatedUser.id, testEmail);
    await createUnverifiedSecondaryEmail(db, isolatedUser.id, unverifiedEmail);

    await isolatedPage.goto(route("/[locale=locale]/settings/account", { locale: "fi" }));
    await waitForHydration(isolatedPage);
    const emailRow = getEmailRow(isolatedPage, testEmail);
    const unverifiedRow = getEmailRow(isolatedPage, unverifiedEmail);
    await expect(unverifiedRow).toContainText("Vahvistamaton");
    await expect(unverifiedRow.getByTestId("make-primary-email")).toBeHidden();

    await emailRow.getByTestId("make-primary-email").click();
    await isolatedPage
      .getByRole("alertdialog")
      .getByRole("button", { name: /vaihda ensisijaiseksi/i })
      .click();

    // The old primary email is kept as a verified secondary email
    await expect(isolatedPage.getByTestId("primary-email")).toContainText(testEmail);
    await expect(getEmailRow(isolatedPage, isolatedUser.email)).toContainText("Vahvistettu");
    await expect(emailRow).toBeHidden();
  });
});
