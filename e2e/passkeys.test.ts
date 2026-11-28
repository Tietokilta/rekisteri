import { test, expect, type UserInfo } from "./fixtures/auth";
import { WebAuthnHelper } from "./fixtures/webauthn";
import postgres from "postgres";
import { drizzle } from "drizzle-orm/postgres-js";
import * as table from "#lib/server/db/schema.js";
import { relations } from "#lib/server/db/relations.js";
import { eq } from "drizzle-orm";
import path from "node:path";
import fs from "node:fs";
import { route } from "../src/lib/ROUTES";

/**
 * Passkey E2E Tests
 *
 * Tests passkey registration, management, and authentication flows.
 * Uses virtual WebAuthn authenticator for testing.
 *
 * CRITICAL: CDP-based virtual authenticators cannot run in parallel.
 * This file is configured for serial execution with a single worker.
 */

// Force serial execution across entire file
test.describe.configure({ mode: "serial" });

test.describe("Passkey Management", () => {
  let webauthn: WebAuthnHelper;
  let client: ReturnType<typeof postgres>;
  let db: ReturnType<typeof drizzle>;
  let adminUser: UserInfo;

  test.beforeAll(async () => {
    const dbUrl = process.env.DATABASE_URL_TEST;
    if (!dbUrl) throw new Error("DATABASE_URL_TEST not set");
    client = postgres(dbUrl);
    db = drizzle({ client, relations });

    // Load admin user info
    const userInfoPath = path.join(process.cwd(), "e2e/.auth/admin-user.json");
    adminUser = JSON.parse(fs.readFileSync(userInfoPath, "utf8")) as UserInfo;

    // Clean up any existing passkeys before tests
    await db.delete(table.passkey).where(eq(table.passkey.userId, adminUser.id));
  });

  test.afterAll(async () => {
    await client.end();
  });

  test.beforeEach(async ({ adminPage }) => {
    // Clean up passkeys from previous test
    await db.delete(table.passkey).where(eq(table.passkey.userId, adminUser.id));

    // Navigate first, before setting up CDP session
    await adminPage.goto(route("/[locale=locale]/settings/account", { locale: "fi" }));

    // Wait for the page element to ensure page is ready
    await adminPage.getByTestId("add-passkey-button-header").waitFor({ state: "visible" });

    // NOW set up virtual authenticator after page is stable
    webauthn = new WebAuthnHelper(adminPage);
    await webauthn.enable();
  });

  test.afterEach(async () => {
    if (webauthn) {
      await webauthn.disable();
    }
  });

  test("should register passkey with default name", async ({ adminPage }) => {
    // Click add passkey button in empty state
    await adminPage.getByTestId("add-passkey-button-header").click();

    // Wait for WebAuthn ceremony to complete (save button appears)
    const saveButton = adminPage.getByRole("button", { name: /tallenna/i });
    await saveButton.waitFor({ state: "visible" });

    // Save with default name (date-based)
    await saveButton.click();

    // Verify passkey appears in list with date-based name
    await expect(adminPage.getByText(/passkey \d{4}-\d{2}-\d{2}/i)).toBeVisible();
  });

  test("should register passkey with custom name", async ({ adminPage }) => {
    const customName = "Testitunniste";

    await adminPage.getByTestId("add-passkey-button-header").click();

    // Wait for the name input to appear (after WebAuthn ceremony completes)
    const nameInput = adminPage.getByPlaceholder(/passkey/i);
    await nameInput.waitFor({ state: "visible" });

    // Enter custom name
    await nameInput.fill(customName);
    await adminPage.getByRole("button", { name: /tallenna/i }).click();

    // Verify custom name appears
    await expect(adminPage.getByText(customName)).toBeVisible();
  });

  test("should rename existing passkey", async ({ adminPage }) => {
    const originalName = "Alkuperäinen";
    const newName = "Uudelleennimetty";

    // Register passkey
    await adminPage.getByTestId("add-passkey-button-header").click();
    const nameInput = adminPage.getByPlaceholder(/passkey/i);
    await nameInput.waitFor({ state: "visible" });
    await nameInput.fill(originalName);
    await adminPage.getByRole("button", { name: /tallenna/i }).click();
    await expect(adminPage.getByText(originalName)).toBeVisible();

    // Rename
    await adminPage.getByRole("button", { name: /nimeä uudelleen/i }).click();
    await adminPage.getByLabel(/nimi|name/i).fill(newName);
    await adminPage.getByRole("button", { name: /tallenna/i }).click();

    // Verify new name
    await expect(adminPage.getByText(newName)).toBeVisible();
    await expect(adminPage.getByText(originalName)).not.toBeVisible();
  });

  test("should delete passkey after confirmation", async ({ adminPage }) => {
    const passkeyName = "Poistettava";

    // Register passkey
    await adminPage.getByTestId("add-passkey-button-header").click();
    const nameInput = adminPage.getByPlaceholder(/passkey/i);
    await nameInput.waitFor({ state: "visible" });
    await nameInput.fill(passkeyName);
    await adminPage.getByRole("button", { name: /tallenna/i }).click();
    await expect(adminPage.getByText(passkeyName)).toBeVisible();

    // Delete, then confirm
    await adminPage.getByRole("button", { name: /poista avainkoodi/i }).click();
    const confirm = adminPage.getByRole("alertdialog");
    await expect(confirm).toContainText(passkeyName);
    await confirm.getByRole("button", { name: "Poista" }).click();
    // The dialog names the passkey too, so wait for it to close before checking the list
    await expect(confirm).toBeHidden();

    // Verify removed - should show the empty state
    await expect(adminPage.getByText(passkeyName)).not.toBeVisible();
    await expect(adminPage.getByTestId("no-passkeys")).toHaveText(/ei avainkoodeja/i);
  });
});

test.describe("Passkey Authentication", () => {
  let webauthn: WebAuthnHelper;
  let client: ReturnType<typeof postgres>;
  let db: ReturnType<typeof drizzle>;
  let adminUser: UserInfo;

  test.beforeAll(async () => {
    const dbUrl = process.env.DATABASE_URL_TEST;
    if (!dbUrl) throw new Error("DATABASE_URL_TEST not set");
    client = postgres(dbUrl);
    db = drizzle({ client, relations });

    // Load admin user info
    const userInfoPath = path.join(process.cwd(), "e2e/.auth/admin-user.json");
    adminUser = JSON.parse(fs.readFileSync(userInfoPath, "utf8")) as UserInfo;

    // Clean up any existing passkeys before tests
    await db.delete(table.passkey).where(eq(table.passkey.userId, adminUser.id));
  });

  test.afterAll(async () => {
    await client.end();
  });

  test.beforeEach(async ({ adminPage }) => {
    // Clean up passkeys from previous test
    await db.delete(table.passkey).where(eq(table.passkey.userId, adminUser.id));

    // Navigate and wait for page to be ready
    await adminPage.goto(route("/[locale=locale]/settings/account", { locale: "fi" }));
    await adminPage.getByTestId("add-passkey-button-header").waitFor({ state: "visible" });

    // Set up virtual authenticator
    webauthn = new WebAuthnHelper(adminPage);
    await webauthn.enable();

    // Register passkey for admin user
    await adminPage.getByTestId("add-passkey-button-header").click();
    const nameInput = adminPage.getByPlaceholder(/passkey/i);
    await nameInput.waitFor({ state: "visible" });
    await nameInput.fill("Testilaite");
    await adminPage.getByRole("button", { name: /tallenna/i }).click();
    await expect(adminPage.getByText("Testilaite")).toBeVisible();

    // Clear cookies to simulate logout (stay in same context)
    await adminPage.context().clearCookies();
  });

  test.afterEach(async () => {
    if (webauthn) {
      await webauthn.disable();
    }
  });

  test("should sign in with passkey", async ({ adminPage, adminUser }) => {
    await adminPage.goto(route("/[locale=locale]/sign-in", { locale: "fi" }));

    // Enter email
    await adminPage.getByLabel(/sähköposti/i).fill(adminUser.email);
    await adminPage.getByRole("button", { name: /jatka/i }).click();
    await adminPage.waitForURL(/sign-in\/method/);

    // Select passkey authentication
    // Virtual authenticator (with registered credential) exists in this context
    await adminPage.getByTestId("sign-in-with-passkey-button").click();

    // Should be signed in and redirected to home
    await adminPage.waitForURL("/fi");
    await expect(adminPage.getByRole("button", { name: /kirjaudu ulos/i })).toBeVisible();
  });

  test("should allow fallback to email OTP", async ({ adminPage, adminUser }) => {
    await adminPage.goto(route("/[locale=locale]/sign-in", { locale: "fi" }));

    // Enter email
    await adminPage.getByLabel(/sähköposti/i).fill(adminUser.email);
    await adminPage.getByRole("button", { name: /jatka/i }).click();
    await adminPage.waitForURL(/sign-in\/method/);

    // Verify passkey option is shown
    await expect(adminPage.getByTestId("sign-in-with-passkey-button")).toBeVisible();

    // Choose email OTP instead (use specific text to avoid matching "Käytä toista sähköpostiosoitetta")
    await adminPage.getByRole("button", { name: /lähetä sähköpostikoodi/i }).click();

    // Should navigate to OTP entry
    await adminPage.waitForURL(/sign-in\/email/);
    // Page shows "Lähetimme 8-merkkisen koodin" (We sent an 8-character code)
    await expect(adminPage.getByText(/lähetimme.*koodin/i)).toBeVisible();
  });
});
