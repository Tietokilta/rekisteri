import { test, expect } from "./fixtures/db";
import type { BrowserContext, Page } from "@playwright/test";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import * as table from "#lib/server/db/schema.js";
import { eq } from "drizzle-orm";
import { route } from "../src/lib/ROUTES";
import type { Schema } from "../src/lib/server/db";

/**
 * Request a sign-in code for the address in this browser and land on the
 * code entry page.
 */
async function requestSignInCode(page: Page, email: string): Promise<void> {
  await page.goto(route("/[locale=locale]/sign-in", { locale: "fi" }));
  await page.locator("#email").fill(email);
  await page.locator('button[type="submit"]').click();

  // Method selection: ask for a code by email. The email-code form is the
  // first form on the page; the other form changes the address.
  await page.waitForURL(/sign-in\/method/);
  await page.locator("form").first().locator('button[type="submit"]').click();
  await page.waitForURL(/sign-in\/email/);
}

/** Read the code belonging to this browser from its OTP cookie. */
async function codeForContext(db: PostgresJsDatabase<Schema>, context: BrowserContext): Promise<string> {
  const cookies = await context.cookies();
  const otpCookie = cookies.find((cookie) => cookie.name === "email_otp");
  if (!otpCookie) throw new Error("No email_otp cookie");
  const [otp] = await db.select().from(table.emailOTP).where(eq(table.emailOTP.id, otpCookie.value));
  if (!otp) throw new Error("OTP not found");
  return otp.code;
}

test.describe("Sign-in code requested from two browsers", () => {
  test("a code requested from a second browser does not cancel the first code", async ({ browser, db }, testInfo) => {
    const email = `sign-in-two-browsers-w${testInfo.workerIndex}-${Date.now()}@example.com`;

    const contextA = await browser.newContext();
    const contextB = await browser.newContext();
    try {
      const pageA = await contextA.newPage();
      const pageB = await contextB.newPage();

      await requestSignInCode(pageA, email);
      await requestSignInCode(pageB, email);

      // Both codes are still pending: the second request must not have
      // deleted the first one.
      const otps = await db.select().from(table.emailOTP).where(eq(table.emailOTP.email, email));
      expect(otps).toHaveLength(2);

      // The first browser's code still signs it in.
      const codeA = await codeForContext(db, contextA);
      await pageA.locator('[data-slot="input-otp"]').pressSequentially(codeA);
      await expect(pageA).not.toHaveURL(/sign-in/);
      await expect(pageA.locator('[data-testid="otp-error"]')).toHaveCount(0);
    } finally {
      await contextA.close();
      await contextB.close();

      await db.delete(table.emailOTP).where(eq(table.emailOTP.email, email));
      const [user] = await db.select().from(table.user).where(eq(table.user.email, email));
      if (user) {
        await db.delete(table.session).where(eq(table.session.userId, user.id));
        await db.delete(table.member).where(eq(table.member.userId, user.id));
        await db.delete(table.auditLog).where(eq(table.auditLog.userId, user.id));
        await db.delete(table.user).where(eq(table.user.id, user.id));
      }
    }
  });
});
