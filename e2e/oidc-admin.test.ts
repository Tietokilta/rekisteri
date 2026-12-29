import assert from "node:assert";
import { test, expect } from "./fixtures/oidc-client";
import { waitForHydration } from "./helpers/hydration";
import * as table from "../src/lib/server/db/schema";
import { eq } from "drizzle-orm";
import { verifyClientSecret } from "../src/lib/server/oidc/secret";
import { ALLOW_BUTTON, authorizeUrl, openTab, REDIRECT_URI, waitForCallbackUrl } from "./helpers/oidc";

// An admin registers an application on the Applications page and gets a secret it can sign in with.
// Redirect URI validation is unit-tested in tests/unit/oidc-client-schema.test.ts.

test.describe("OIDC applications admin", () => {
  const name = `E2E Admin App ${crypto.randomUUID().slice(0, 8)}`;

  test.afterEach(async ({ db }) => {
    await db.delete(table.oidcClient).where(eq(table.oidcClient.name, name));
  });

  test("create an application, make it members-only and delete it", async ({ adminPage, db }) => {
    await adminPage.goto("/en/admin/settings");
    await expect(adminPage.getByRole("tab")).toHaveCount(4);
    await expect(adminPage.getByRole("list", { name: "Membership" }).getByRole("link")).toHaveText([
      "Members",
      "Memberships",
      "Membership types",
      "Meetings",
      "Verify QR",
    ]);
    const identity = adminPage.getByRole("list", { name: "Identity & access" });
    await expect(identity.getByRole("link", { name: "Users" })).toHaveAttribute("href", "/en/admin/users");
    await expect(adminPage.getByRole("list", { name: "Organization" }).getByRole("link")).toHaveText("Settings");
    await identity.getByRole("link", { name: "Applications" }).click();
    await expect(adminPage).toHaveURL("/en/admin/applications");
    await expect(adminPage.getByRole("heading", { name: "Applications", level: 1 })).toBeVisible();

    // Create, with the profile scope and refresh tokens
    await adminPage.getByRole("button", { name: "New application" }).click();
    await adminPage.locator("#create-app-name").fill(name);
    await adminPage.locator("#create-redirect-uris").fill(REDIRECT_URI);
    await adminPage.getByTestId("scope_category_create_profile").check();
    await adminPage.getByTestId("scope_category_create_groups").check();
    await adminPage.getByRole("checkbox", { name: /Hallinto hallinto/ }).check();
    await adminPage.getByTestId("scope_category_create_offline_access").check();
    await adminPage.getByRole("button", { name: "Create", exact: true }).click();

    // The secret is shown once
    const secretDialog = adminPage.getByRole("alertdialog").filter({ hasText: "New client secret generated" });
    const secret = (await secretDialog.locator("code").textContent())?.trim() ?? "";
    expect(secret).toMatch(/^sec_/);
    const [client] = await db.select().from(table.oidcClient).where(eq(table.oidcClient.name, name));
    assert(client, "Client was not created");
    expect(client.scopes).toEqual(expect.arrayContaining(["openid", "profile", "offline_access"]));
    const hallinto = await db.query.userGroup.findFirst({ where: { slug: "hallinto" } });
    expect(client.sharedGroupIds).toEqual([hallinto?.id]);
    expect(client.redirectUris).toEqual([REDIRECT_URI]);
    expect(client.requireActiveMembership).toBe(false);
    // The app authenticates with the shown secret (the token endpoint's check)
    expect(await verifyClientSecret(secret, client.clientSecret)).toBe(true);

    // Make it members-only
    await secretDialog.getByRole("button", { name: "Done" }).click();
    const row = adminPage.getByTestId(`oidc-client-row-${client.clientId}`);
    await row.getByTitle("Edit").click();
    await expect(adminPage.getByRole("checkbox", { name: /Hallinto hallinto/ })).toBeChecked();
    await adminPage.getByTestId("scope_category_edit_groups").uncheck();
    await adminPage.getByRole("checkbox", { name: /Members only/ }).click();
    await adminPage.getByRole("button", { name: "Save", exact: true }).click();
    await expect(row.getByText("Members only")).toBeVisible();
    const [updated] = await db.select().from(table.oidcClient).where(eq(table.oidcClient.clientId, client.clientId));
    expect(updated?.sharedGroupIds).toEqual([]);
    expect(updated?.requireActiveMembership).toBe(true);

    // Delete it
    await row.getByTitle("Delete").click();
    await adminPage.getByRole("alertdialog").getByRole("button", { name: "Delete" }).click();
    await expect(row).toBeHidden();
    expect(await db.select().from(table.oidcClient).where(eq(table.oidcClient.clientId, client.clientId))).toHaveLength(
      0,
    );
  });
});

test.describe("OIDC applications admin create dialog", () => {
  const name = `E2E Reset App ${crypto.randomUUID().slice(0, 8)}`;

  test.afterEach(async ({ db }) => {
    await db.delete(table.oidcClient).where(eq(table.oidcClient.name, name));
  });

  test("starts from the defaults every time it opens", async ({ adminPage, db }) => {
    const dialog = adminPage.getByRole("alertdialog");
    const nameInput = adminPage.locator("#create-app-name");
    const redirectInput = adminPage.locator("#create-redirect-uris");
    const membersOnly = dialog.getByRole("checkbox", { name: /Members only/ });
    const scope = (key: string) => adminPage.getByTestId(`scope_category_create_${key}`);
    const issue = dialog.getByText(/Redirect URIs must be absolute https URLs/);

    const expectDefaults = async () => {
      await expect(nameInput).toHaveValue("");
      await expect(redirectInput).toHaveValue("");
      await expect(membersOnly).not.toBeChecked();
      await expect(scope("profile")).toBeChecked();
      await expect(scope("email")).toBeChecked();
      await expect(scope("membership")).toBeChecked();
      await expect(scope("offline_access")).not.toBeChecked();
      await expect(issue).toBeHidden();
    };

    await adminPage.goto("/en/admin/applications");
    await waitForHydration(adminPage);
    const openDialog = () => adminPage.getByRole("button", { name: "New application" }).click();

    // A rejected submit, then cancel: the issue and the typed values don't come back
    await openDialog();
    await expectDefaults();
    await nameInput.fill(name);
    await redirectInput.fill("javascript:alert(1)");
    await membersOnly.click();
    await scope("offline_access").check();
    await adminPage.getByRole("button", { name: "Create", exact: true }).click();
    await expect(issue).toBeVisible();
    expect(await db.select().from(table.oidcClient).where(eq(table.oidcClient.name, name))).toHaveLength(0);
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await expect(dialog).toBeHidden();

    await openDialog();
    await expectDefaults();

    // Reopening with the keyboard while the close animation is still running
    await nameInput.fill(name);
    await scope("offline_access").check();
    await adminPage.keyboard.press("Escape");
    await adminPage.keyboard.press("Enter");
    await expectDefaults();

    // A successful create with non-default choices
    await nameInput.fill(name);
    await redirectInput.fill(REDIRECT_URI);
    await membersOnly.click();
    await scope("offline_access").check();
    await scope("profile").uncheck();
    await adminPage.getByRole("button", { name: "Create", exact: true }).click();
    const secretDialog = adminPage.getByRole("alertdialog").filter({ hasText: "New client secret generated" });
    await secretDialog.getByRole("button", { name: "Done" }).click();
    await expect(secretDialog).toBeHidden();
    const [client] = await db.select().from(table.oidcClient).where(eq(table.oidcClient.name, name));
    expect(client?.scopes).toEqual(expect.arrayContaining(["offline_access"]));
    expect(client?.scopes).not.toContain("profile");
    expect(client?.requireActiveMembership).toBe(true);

    await openDialog();
    await expectDefaults();
  });
});

test("restrict sign-in independently of group sharing and recheck pending consent", async ({
  adminPage,
  isolatedPage,
  createOidcClient,
  db,
}) => {
  const { clientId } = await createOidcClient();
  const pending = await openTab(isolatedPage.context(), authorizeUrl(clientId));
  const allow = pending.page.getByRole("button", { name: ALLOW_BUTTON });
  await expect(allow).toBeVisible();
  await adminPage.goto("/en/admin/applications");
  await waitForHydration(adminPage);
  const row = adminPage.getByTestId(`oidc-client-row-${clientId}`);
  const edit = row.getByTitle("Edit");
  const dialog = adminPage.getByRole("alertdialog");
  const requireGroup = dialog.getByRole("checkbox", { name: /Require at least one/ });
  const save = dialog.getByRole("button", { name: "Save", exact: true });
  await edit.click();
  await requireGroup.click();
  await expect(save).toBeDisabled();
  const board = dialog.getByRole("checkbox", { name: /Hallitus hallitus/ });
  await board.check();
  await save.click();
  await expect(row).toContainText("hallitus");
  const callback = await waitForCallbackUrl(pending.page, () => allow.click());
  expect(callback.searchParams.get("error")).toBe("access_denied");
  await isolatedPage.goto(authorizeUrl(clientId));
  await expect(isolatedPage.getByText(/Et kuulu kirjautumiseen/)).toBeVisible();
  const client = await db.query.oidcClient.findFirst({ where: { clientId } });
  expect(client?.sharedGroupIds).toEqual([]);
  expect(client?.scopes).toEqual(["openid"]);
  await edit.click();
  await expect(board).toBeChecked();
  await board.uncheck();
  await expect(save).toBeDisabled();
  await requireGroup.click();
  await save.click();
  await expect(row).not.toContainText("hallitus");
  await isolatedPage.reload();
  await expect(isolatedPage.getByRole("button", { name: ALLOW_BUTTON })).toBeVisible();
});

test("a stale application edit cannot reopen group-restricted sign-in", async ({ adminPage, createOidcClient, db }) => {
  const { clientId } = await createOidcClient();
  await adminPage.goto("/en/admin/applications");
  await waitForHydration(adminPage);
  await adminPage.getByTestId(`oidc-client-row-${clientId}`).getByTitle("Edit").click();
  const dialog = adminPage.getByRole("alertdialog");
  await expect(dialog).toBeVisible();
  const group = await db.query.userGroup.findFirst({ where: { slug: "hallinto" } });
  assert(group);
  await db
    .update(table.oidcClient)
    .set({ requiredGroupIds: [group.id] })
    .where(eq(table.oidcClient.clientId, clientId));
  await dialog.getByRole("button", { name: "Save", exact: true }).click();
  await expect(dialog.getByText(/settings changed/)).toBeVisible();
  const client = await db.query.oidcClient.findFirst({ where: { clientId } });
  expect(client?.requiredGroupIds).toEqual([group.id]);
});

test("clicking outside dismisses the create and edit application modals", async ({ adminPage, createOidcClient }) => {
  const { clientId } = await createOidcClient();
  await adminPage.goto("/en/admin/applications");
  await waitForHydration(adminPage);
  const dialog = adminPage.getByRole("alertdialog");

  await adminPage.getByRole("button", { name: "New application" }).click();
  await expect(dialog).toBeVisible();
  await adminPage.mouse.click(5, 5);
  await expect(dialog).toBeHidden();

  await adminPage.getByTestId(`oidc-client-row-${clientId}`).getByTitle("Edit").click();
  await expect(dialog).toBeVisible();
  await adminPage.mouse.click(5, 5);
  await expect(dialog).toBeHidden();
});

test("a one-time secret stays open until the admin is done with it", async ({ adminPage, createOidcClient }) => {
  const { clientId } = await createOidcClient();
  await adminPage.goto("/en/admin/applications");
  await waitForHydration(adminPage);
  const dialog = adminPage.getByRole("alertdialog");

  await adminPage.getByTestId(`oidc-client-row-${clientId}`).getByRole("button", { name: "Regenerate secret" }).click();
  await dialog.getByRole("button", { name: "Regenerate" }).click();
  await expect(dialog.locator("code")).toHaveText(/^sec_/);

  await adminPage.mouse.click(5, 5);
  await adminPage.keyboard.press("Escape");
  await dialog.getByRole("button", { name: "Done" }).click();
  await expect(dialog).toBeHidden();
});

test("readonly admins can inspect endpoints but cannot manage applications", async ({
  readonlyAdminPage: page,
  createOidcClient,
}) => {
  const { clientId } = await createOidcClient();
  await page.goto("/en/admin/applications");
  const row = page.getByTestId(`oidc-client-row-${clientId}`);
  await expect(row).toBeVisible();
  await expect(page.getByRole("button", { name: "New application" })).toBeHidden();
  await expect(row.getByRole("button", { name: "Edit" })).toBeDisabled();
  await expect(row.getByRole("button", { name: "Delete" })).toBeDisabled();
  await expect(row.getByRole("button", { name: "Regenerate secret" })).toBeDisabled();
  await page.getByRole("button", { name: "Endpoints" }).click();
  await expect(
    page.getByRole("alertdialog").getByText("/.well-known/openid-configuration", { exact: false }),
  ).toBeVisible();
});

test("mobile navigation opens Applications in Finnish", async ({ adminPage }) => {
  await adminPage.setViewportSize({ width: 390, height: 844 });
  await adminPage.goto("/fi/admin/settings");
  await waitForHydration(adminPage);
  await adminPage.getByRole("button", { name: "Open navigation menu" }).click();
  const menu = adminPage.getByRole("navigation");
  await expect(menu.getByRole("list", { name: "Jäsenyys" })).toBeVisible();
  await expect(menu.getByRole("list", { name: "Organisaatio" })).toBeVisible();
  await menu.getByRole("list", { name: "Identiteetti ja oikeudet" }).getByRole("link", { name: "Sovellukset" }).click();
  await expect(adminPage.getByRole("heading", { name: "Sovellukset", level: 1 })).toBeVisible();
});

test("ordinary users cannot see or open admin applications", async ({ isolatedPage }) => {
  await isolatedPage.goto("/en/settings/account");
  await expect(isolatedPage.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(isolatedPage.getByRole("link", { name: "Applications", exact: true })).toBeHidden();
  const response = await isolatedPage.request.get("/en/admin/applications");
  expect(response.status()).toBe(404);
});
