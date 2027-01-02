import assert from "node:assert";
import { test, expect } from "./fixtures/isolated-user";
import type { Page } from "@playwright/test";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import * as table from "#lib/server/db/schema.js";
import { eq } from "drizzle-orm";
import { route } from "../src/lib/ROUTES";
import type { Schema } from "../src/lib/server/db";
import { waitForHydration } from "./helpers/hydration";

async function requestSignInCode(
  page: Page,
  db: PostgresJsDatabase<Schema>,
  email: string,
  onMethodPage?: () => Promise<void>,
) {
  await page.getByLabel(/sähköposti/i).fill(email);
  await page.getByRole("button", { name: /jatka/i }).click();
  await page.waitForURL(/sign-in\/method/);
  await onMethodPage?.();
  await page.getByRole("button", { name: /lähetä sähköpostikoodi/i }).click();
  await page.waitForURL(/sign-in\/email/);

  const cookie = (await page.context().cookies()).find(({ name }) => name === "email_otp");
  assert(cookie, "OTP cookie not found");
  const [otp] = await db.select().from(table.emailOTP).where(eq(table.emailOTP.id, cookie.value));
  assert(otp, "OTP not found");
  return otp.code;
}

async function enterSignInCode(page: Page, code: string) {
  await waitForHydration(page);
  await page.getByRole("textbox").pressSequentially(code);
}

async function deleteUserByEmail(db: PostgresJsDatabase<Schema>, email: string) {
  const [user] = await db.select().from(table.user).where(eq(table.user.email, email));
  await db.delete(table.emailOTP).where(eq(table.emailOTP.email, email));
  if (!user) return;
  await db.delete(table.session).where(eq(table.session.userId, user.id));
  await db.delete(table.auditLog).where(eq(table.auditLog.userId, user.id));
  await db.delete(table.user).where(eq(table.user.id, user.id));
}

test.describe("First-time user flow", () => {
  test("two browsers can sign in with their own codes for the same address", async ({ page, browser, db }) => {
    const email = `test-sign-in-${crypto.randomUUID()}@example.com`;
    const context = await browser.newContext();
    try {
      const other = await context.newPage();
      const signIn = route("/[locale=locale]/sign-in", { locale: "fi" });
      await page.goto(signIn);
      const first = await requestSignInCode(page, db, email);
      await other.goto(signIn);
      const second = await requestSignInCode(other, db, email);

      await enterSignInCode(page, first);
      await expect(page.getByTestId("onboarding-checklist")).toBeVisible();
      await enterSignInCode(other, second);
      await expect(other.getByTestId("onboarding-checklist")).toBeVisible();
    } finally {
      await context.close();
      await deleteUserByEmail(db, email);
    }
  });

  test("visitors can compare memberships before giving an email", async ({ page }) => {
    await page.goto(route("/[locale=locale]/sign-in", { locale: "en" }));
    await page.getByRole("link", { name: /Become a member.*Explore memberships and fees/i }).click();
    await expect(page.getByRole("link", { name: /Regular member.*aalto\.fi/i }).first()).toContainText("20.00");
    await expect(page.getByRole("link", { name: /External member/i }).first()).toBeVisible();
    await expect(page.getByRole("textbox")).toHaveCount(0);
  });

  test("a public choice survives sign-in and profile completion", async ({ page, db }) => {
    const email = `test-selection-${crypto.randomUUID()}@example.com`;
    try {
      await page.goto(route("/[locale=locale]/join", { locale: "fi" }));
      const regular = page.getByRole("link", { name: /Varsinainen jäsen.*aalto\.fi/i }).first();
      await expect(regular).toContainText("20,00");
      const href = await regular.getAttribute("href");
      assert(href);
      await regular.click();
      await expect(page.getByText("Varsinainen jäsen", { exact: true })).toBeVisible();
      await enterSignInCode(page, await requestSignInCode(page, db, email));
      await page.getByLabel(/etunimet/i).fill("Uusi");
      await page.getByLabel(/sukunimi/i).fill("Jäsen");
      await page.getByLabel(/kotikunta/i).fill("Espoo");
      await page.getByRole("button", { name: /tallenna/i }).click();
      await expect(page).toHaveURL(href);
      await expect(page.getByTestId("student-email-verification")).toBeVisible();
      const selectedId = new URL(href, page.url()).searchParams.get("membership");
      assert(selectedId);
      await expect(page.getByRole("main").getByRole("radio", { checked: true })).toHaveValue(selectedId);
    } finally {
      await deleteUserByEmail(db, email);
    }
  });

  test("a link overrides the saved choice and follows changes on reload", async ({ isolatedPage: page }) => {
    const purchase = route("/[locale=locale]/new", { locale: "en" });
    await page.goto(purchase);
    await waitForHydration(page);
    const main = page.getByRole("main");
    const regular = main.getByRole("radio", { name: /Regular member/i }).first();
    const id = await regular.inputValue();
    await main
      .getByRole("radio", { name: /External member/i })
      .first()
      .check();
    await page.goto(`${purchase}?membership=${id}`);
    await expect(regular).toBeChecked();
    const supporting = main.getByRole("radio", { name: /Supporting member/i }).first();
    await supporting.check();
    await expect(page).toHaveURL(`${purchase}?membership=${await supporting.inputValue()}`);
    await regular.check();
    await expect(page).toHaveURL(`${purchase}?membership=${id}`);
    await page.getByRole("link", { name: "Buy membership" }).first().click();
    await expect(page).toHaveURL(purchase);
    await supporting.check();
    await page.goBack();
    await expect(regular).toBeChecked();
    await supporting.check();
    await expect(page).toHaveURL(`${purchase}?membership=${await supporting.inputValue()}`);
    await page.reload();
    await expect(supporting).toBeChecked();

    // An unavailable link must not silently restore a different membership.
    await page.goto(`${purchase}?membership=${crypto.randomUUID()}`);
    await waitForHydration(page);
    await expect(supporting).toBeVisible();
    await expect(main.getByRole("radio", { checked: true })).toHaveCount(0);
  });

  test("new user returns to the membership page after sign-in and profile save", async ({ browser, db }) => {
    const email = `test-onboarding-${crypto.randomUUID()}@example.com`;
    const context = await browser.newContext();
    const page = await context.newPage();

    try {
      // Visiting a protected page sends the user to sign-in, remembering the page
      await page.goto(route("/[locale=locale]/new", { locale: "fi" }));
      await page.waitForURL(/\/fi\/sign-in\?next=%2Ffi%2Fnew/);

      const code = await requestSignInCode(page, db, email, async () => {
        // New users must use the email code, so it's the primary option
        const buttons = page.getByRole("main").getByRole("button");
        await expect(buttons.first()).toHaveText(/lähetä sähköpostikoodi/i);
      });
      await enterSignInCode(page, code);

      // Back on the membership page; the profile is still empty
      await page.waitForURL(/\/fi\/new$/);
      await page.getByRole("link", { name: /siirry profiiliin/i }).click();
      await page.waitForURL(/settings\/profile\?next=/);

      await page.getByLabel(/etunimet/i).fill("Uusi");
      await page.getByLabel(/sukunimi/i).fill("Jäsen");
      await page.getByLabel(/kotikunta/i).fill("Espoo");
      await page.getByRole("button", { name: /tallenna/i }).click();

      // Saving continues to the membership page
      await page.waitForURL(/\/fi\/new$/);
      await expect(page.getByRole("button", { name: /osta jäsenyys/i })).toBeVisible();
    } finally {
      await context.close();
      await deleteUserByEmail(db, email);
    }
  });

  test("passkey comes first after it was used last, and the email code still works", async ({ page }) => {
    const email = `test-onboarding-${crypto.randomUUID()}@example.com`;
    await page.goto(route("/[locale=locale]/sign-in", { locale: "fi" }));
    await page.evaluate((key) => localStorage.setItem(key, JSON.stringify("passkey")), `signInMethod:${email}`);
    await page.getByLabel(/sähköposti/i).fill(email);
    await page.getByRole("button", { name: /jatka/i }).click();
    await page.waitForURL(/sign-in\/method/);

    const buttons = page.getByRole("main").getByRole("button");
    await expect(buttons.first()).toHaveText(/avainkoodilla/i);
    await page.getByRole("button", { name: /lähetä sähköpostikoodi/i }).click();
    await page.waitForURL(/sign-in\/email/);
  });

  test("switching language keeps the next parameter", async ({ page }) => {
    await page.goto(`${route("/[locale=locale]/sign-in", { locale: "fi" })}?next=%2Ffi%2Fnew`);
    await page.getByRole("radio", { name: "en" }).click();
    await expect(page).toHaveURL(/\/en\/sign-in\?next=%2Ffi%2Fnew/);
  });
});

test.describe("Onboarding checklist", () => {
  test("user without a profile is asked to fill in their details first", async ({ isolatedPage, isolatedUser, db }) => {
    await db
      .update(table.user)
      .set({ firstNames: null, lastName: null, homeMunicipality: null })
      .where(eq(table.user.id, isolatedUser.id));

    await isolatedPage.goto(route("/[locale=locale]", { locale: "fi" }));

    const checklist = isolatedPage.getByTestId("onboarding-checklist");
    await expect(checklist).toBeVisible();
    await expect(checklist.getByRole("link", { name: /täytä tiedot/i })).toHaveAttribute(
      "href",
      "/fi/settings/profile?next=%2Ffi%2Fnew",
    );
  });

  test("the personal email prompt comes after the checklist and stays hidden after Later", async ({
    isolatedPage,
    isolatedUser,
    db,
  }) => {
    await db
      .update(table.user)
      .set({ email: `test-onboarding-${crypto.randomUUID()}@aalto.fi` })
      .where(eq(table.user.id, isolatedUser.id));

    await isolatedPage.goto(route("/[locale=locale]", { locale: "fi" }));
    const prompt = isolatedPage.getByTestId("personal-email-prompt");
    await expect(
      isolatedPage.locator('[data-testid="onboarding-checklist"] ~ [data-testid="personal-email-prompt"]'),
    ).toBeVisible();

    await prompt.getByRole("button", { name: /myöhemmin/i }).click();
    await expect(prompt).toBeHidden();

    // Not rendered by the server either, so it doesn't flash on the next load
    const html = await (await isolatedPage.request.get(route("/[locale=locale]", { locale: "fi" }))).text();
    expect(html).toContain('data-testid="onboarding-checklist"');
    expect(html).not.toContain('data-testid="personal-email-prompt"');
  });

  test("user with a profile but no membership continues to choose a membership", async ({ isolatedPage }) => {
    await isolatedPage.goto(route("/[locale=locale]", { locale: "fi" }));

    const checklist = isolatedPage.getByTestId("onboarding-checklist");
    await expect(checklist.getByText(/valmis/i)).toBeAttached();
    await expect(checklist.getByRole("link", { name: /valitse jäsenyys/i })).toHaveAttribute("href", "/fi/new");
  });
});
