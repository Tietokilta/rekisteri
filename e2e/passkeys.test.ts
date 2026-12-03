import { test, expect } from "./fixtures/isolated-user";
import { WebAuthnHelper } from "./fixtures/webauthn";
import type { Page } from "@playwright/test";
import { route } from "../src/lib/ROUTES";

/**
 * Passkey E2E Tests
 *
 * Tests passkey registration, management, and authentication flows.
 * Uses a virtual WebAuthn authenticator, so this file runs in its own Playwright project.
 */

// One virtual authenticator at a time
test.describe.configure({ mode: "default" });

let webauthn: WebAuthnHelper | undefined;

test.beforeEach(async ({ isolatedPage }) => {
  // Navigate first, before setting up the CDP session
  await isolatedPage.goto(route("/[locale=locale]/settings/account", { locale: "fi" }));
  await isolatedPage.getByTestId("add-passkey-button-header").waitFor({ state: "visible" });

  webauthn = new WebAuthnHelper(isolatedPage);
  await webauthn.enable();
});

test.afterEach(async () => {
  await webauthn?.disable();
  webauthn = undefined;
});

async function registerPasskey(page: Page, name?: string) {
  await page.getByTestId("add-passkey-button-header").click();
  // The name input appears once the WebAuthn ceremony completes
  const nameInput = page.getByPlaceholder(/passkey/i);
  await nameInput.waitFor({ state: "visible" });
  if (name) await nameInput.fill(name);
  await page.getByRole("button", { name: /tallenna/i }).click();
}

test("registers a passkey with the default name, renames it and deletes it", async ({ isolatedPage }) => {
  const newName = "Uudelleennimetty";

  await registerPasskey(isolatedPage);
  const defaultName = isolatedPage.getByText(/passkey \d{4}-\d{2}-\d{2}/i);
  await expect(defaultName).toBeVisible();

  await isolatedPage.getByRole("button", { name: /nimeä uudelleen/i }).click();
  await isolatedPage.getByLabel(/nimi|name/i).fill(newName);
  await isolatedPage.getByRole("button", { name: /tallenna/i }).click();
  await expect(isolatedPage.getByText(newName)).toBeVisible();
  await expect(defaultName).toBeHidden();

  await isolatedPage.getByRole("button", { name: /poista avainkoodi/i }).click();
  const confirm = isolatedPage.getByRole("alertdialog");
  await expect(confirm).toContainText(newName);
  await confirm.getByRole("button", { name: "Poista" }).click();
  // The dialog names the passkey too, so wait for it to close before checking the list
  await expect(confirm).toBeHidden();
  await expect(isolatedPage.getByTestId("no-passkeys")).toHaveText(/ei avainkoodeja/i);
  await expect(isolatedPage.getByText(newName)).toBeHidden();
});

test("signs in with a passkey, with the email code offered too", async ({ isolatedPage, isolatedUser }) => {
  await registerPasskey(isolatedPage, "Testilaite");
  await expect(isolatedPage.getByText("Testilaite")).toBeVisible();

  // Sign out by dropping the session cookie; the authenticator stays in this context
  await isolatedPage.context().clearCookies();
  await isolatedPage.goto(route("/[locale=locale]/sign-in", { locale: "fi" }));
  await isolatedPage.getByLabel(/sähköposti/i).fill(isolatedUser.email);
  await isolatedPage.getByRole("button", { name: /jatka/i }).click();
  await isolatedPage.waitForURL(/sign-in\/method/);

  await expect(isolatedPage.getByRole("button", { name: /lähetä sähköpostikoodi/i })).toBeVisible();
  await isolatedPage.getByTestId("sign-in-with-passkey-button").click();

  await isolatedPage.waitForURL("/fi");
  await expect(isolatedPage.getByRole("button", { name: /kirjaudu ulos/i })).toBeVisible();
});
