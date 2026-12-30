import assert from "node:assert";
import { eq } from "drizzle-orm";
import * as table from "#lib/server/db/schema.js";
import { test, expect } from "./fixtures/oidc-client";
import { waitForHydration } from "./helpers/hydration";
import {
  ALLOW_BUTTON,
  authorizeUrl,
  createSessionCookie,
  createTestContext,
  decodeJwt,
  exchangeCode,
  generatePkce,
  openTab,
  waitForCallbackUrl,
} from "./helpers/oidc";

// When the login page may skip the consent screen and reuse the Rekisteri session, and when not.
// The rules behind it are unit-tested in tests/unit/oidc-login-decision.test.ts.

test.describe("OIDC consent and fresh login", () => {
  test("consent shows an inherited group without naming its source", async ({ adminPage, db, createOidcClient }) => {
    const { clientId } = await createOidcClient({ scopes: ["openid", "groups"] });
    const staff = await db.query.userGroup.findFirst({ where: { slug: "hallinto" } });
    assert(staff);
    await db
      .update(table.oidcClient)
      .set({ sharedGroupIds: [staff.id] })
      .where(eq(table.oidcClient.clientId, clientId));
    await adminPage.goto(authorizeUrl(clientId, { scope: "openid groups" }));
    const shared = adminPage.getByRole("list", { name: /Shared now|Näkyy nyt/ });
    await expect(shared.getByRole("listitem")).toHaveText("Hallinto");
    await expect(adminPage.getByRole("listitem").filter({ hasText: "Hallitus" })).toHaveCount(0);
  });

  test("consent covers only the approved scopes; asking for more shows the consent screen again", async ({
    browser,
    db,
    isolatedUser,
    createOidcClient,
  }) => {
    const { clientId } = await createOidcClient({ scopes: ["openid", "profile", "email"] });
    const context = await createTestContext(browser);
    await context.addCookies([await createSessionCookie(db, isolatedUser.id)]);

    const first = await openTab(context, authorizeUrl(clientId, { scope: "openid profile" }));
    await waitForCallbackUrl(first.page, () => first.page.getByRole("button", { name: ALLOW_BUTTON }).click());

    // Same scopes again: no consent screen
    const again = await openTab(context, authorizeUrl(clientId, { scope: "openid profile" }));
    await expect.poll(again.reachedCallback).toBe(true);

    // A scope the user hasn't approved yet: consent screen again
    const more = await openTab(context, authorizeUrl(clientId, { scope: "openid profile email" }));
    expect(more.reachedCallback()).toBe(false);
    await expect(more.page.getByRole("button", { name: ALLOW_BUTTON })).toBeVisible();
    await context.close();
  });

  test("expanding the list of shared groups requires fresh consent, including on an open form", async ({
    browser,
    db,
    isolatedUser,
    createOidcClient,
  }) => {
    const { clientId } = await createOidcClient({ scopes: ["openid", "groups"] });
    const context = await createTestContext(browser);
    await context.addCookies([await createSessionCookie(db, isolatedUser.id)]);
    const board = await db.query.userGroup.findFirst({ where: { slug: "hallitus" } });
    const staff = await db.query.userGroup.findFirst({ where: { slug: "hallinto" } });
    assert(board && staff, "Missing demo groups");
    const share = (sharedGroupIds: string[]) =>
      db.update(table.oidcClient).set({ sharedGroupIds }).where(eq(table.oidcClient.clientId, clientId));
    const open = () => openTab(context, authorizeUrl(clientId, { scope: "openid groups" }));
    await share([]);
    const first = await open();
    await waitForCallbackUrl(first.page, () => first.page.getByRole("button", { name: ALLOW_BUTTON }).click());
    const same = await open();
    await expect.poll(same.reachedCallback).toBe(true);
    await share([board.id]);
    const more = await open();
    const future = more.page.getByRole("list", { name: /Shared if you join|Näkyy, jos liityt/ });
    await expect(future.getByRole("listitem")).toHaveText("Hallitus");
    await expect(more.page.getByRole("listitem").filter({ hasText: "Hallinto" })).toHaveCount(0);
    await share([board.id, staff.id]);
    const allow = more.page.getByRole("button", { name: ALLOW_BUTTON });
    await allow.click();
    await expect(future.getByRole("listitem")).toHaveText(["Hallinto", "Hallitus"]);
    expect(more.reachedCallback()).toBe(false);
    await waitForCallbackUrl(more.page, () => allow.click());
    const consent = await db.query.oidcConsent.findFirst({ where: { clientId } });
    expect(consent?.approvedGroupIds).toEqual([board.id, staff.id]);
    const approvals = await db.query.auditLog.findMany({
      where: { action: "oidc_consent.create", targetId: clientId },
    });
    expect(approvals.map((entry) => entry.metadata)).toContainEqual(
      expect.objectContaining({ consentId: consent?.id, approvedGroupIds: [board.id, staff.id] }),
    );
    await context.close();
  });

  test("explains when an archived assignment would be shared again", async ({
    db,
    isolatedPage,
    isolatedUser,
    createOidcClient,
  }) => {
    const { clientId } = await createOidcClient({ scopes: ["openid", "groups"] });
    const id = crypto.randomUUID();
    await db.insert(table.userGroup).values({ id, slug: id, displayName: "Board", archivedAt: new Date() });
    try {
      await db.insert(table.groupAssignment).values({ id, groupId: id, userId: isolatedUser.id });
      await db
        .update(table.oidcClient)
        .set({ sharedGroupIds: [id] })
        .where(eq(table.oidcClient.clientId, clientId));
      await isolatedPage.goto(authorizeUrl(clientId, { scope: "openid groups" }));
      const restored = isolatedPage.getByRole("list", {
        name: /Shared if membership becomes active again|Näkyy, jos jäsenyys aktivoituu uudelleen/,
      });
      await expect(restored.getByRole("listitem")).toHaveText("Board");
    } finally {
      await db.delete(table.groupAssignment).where(eq(table.groupAssignment.id, id));
      await db.delete(table.userGroup).where(eq(table.userGroup.id, id));
    }
  });

  test("an open consent form cannot approve groups for a different account", async ({
    isolatedPage,
    isolatedUser,
    adminUser,
    db,
    createOidcClient,
  }) => {
    const { clientId } = await createOidcClient({ scopes: ["openid", "groups"] });
    const context = isolatedPage.context();
    const { page } = await openTab(context, authorizeUrl(clientId, { scope: "openid groups" }));
    await expect(page.getByText(isolatedUser.email)).toBeVisible();
    await context.addCookies([await createSessionCookie(db, adminUser.id)]);
    await page.getByRole("button", { name: ALLOW_BUTTON }).click();
    await expect(page.getByText(adminUser.email)).toBeVisible();
    expect(await db.query.oidcConsent.findFirst({ where: { clientId } })).toBeUndefined();
  });

  test("removing and re-adding a shared group requires fresh consent for that group", async ({
    isolatedPage,
    adminPage,
    db,
    createOidcClient,
  }) => {
    const { clientId } = await createOidcClient({ scopes: ["openid", "groups"] });
    const board = await db.query.userGroup.findFirst({ where: { slug: "hallitus" } });
    const staff = await db.query.userGroup.findFirst({ where: { slug: "hallinto" } });
    assert(board && staff);
    await db
      .update(table.oidcClient)
      .set({ sharedGroupIds: [board.id, staff.id] })
      .where(eq(table.oidcClient.clientId, clientId));
    const open = () => openTab(isolatedPage.context(), authorizeUrl(clientId, { scope: "openid groups" }));
    const first = await open();
    await waitForCallbackUrl(first.page, () => first.page.getByRole("button", { name: ALLOW_BUTTON }).click());

    await adminPage.goto("/en/admin/applications");
    await waitForHydration(adminPage);
    const edit = adminPage.getByTestId(`oidc-client-row-${clientId}`).getByTitle("Edit");
    const dialog = adminPage.getByRole("alertdialog");
    for (const checked of [false, true]) {
      await edit.click();
      await dialog.getByRole("checkbox", { name: /Hallitus hallitus/ }).setChecked(checked);
      await dialog.getByRole("button", { name: "Save", exact: true }).click();
      await expect(dialog).toBeHidden();
      const consent = await db.query.oidcConsent.findFirst({ where: { clientId } });
      expect(consent?.approvedGroupIds).toEqual([staff.id]);
    }
    const again = await open();
    await expect(again.page.getByRole("button", { name: ALLOW_BUTTON })).toBeVisible();
  });

  test("prompt=login needs a new sign-in instead of reusing the session", async ({
    browser,
    db,
    isolatedUser,
    createOidcClient,
    request,
  }) => {
    const client = await createOidcClient();
    const context = await createTestContext(browser);
    await context.addCookies([await createSessionCookie(db, isolatedUser.id)]);
    const first = await openTab(context, authorizeUrl(client.clientId));
    await waitForCallbackUrl(first.page, () => first.page.getByRole("button", { name: ALLOW_BUTTON }).click());

    const startedAt = Math.floor(Date.now() / 1000);
    const pkce = generatePkce();
    const forced = await openTab(
      context,
      authorizeUrl(client.clientId, { prompt: "login", challenge: pkce.challenge }),
    );
    expect(forced.reachedCallback()).toBe(false);
    await expect(forced.page.getByTestId("oidc-reauth")).toBeVisible();

    // "Sign in again" logs out and shows the sign-in form
    await forced.page.getByRole("button", { name: /Kirjaudu uudelleen|Sign in again/i }).click();
    await expect(forced.page.locator("input[type=email]")).toBeVisible();

    // Signing in creates a new session, which completes the login with an honest auth_time. Sign-in
    // times are compared at one-second resolution, so date this one past the interaction's second
    // instead of waiting it out.
    await context.addCookies([
      await createSessionCookie(db, isolatedUser.id, { createdAt: new Date(Date.now() + 2000) }),
    ]);
    // (navigate rather than reload: reloading would resubmit the logout POST)
    const loginPage = forced.page.url().split("?", 1)[0] ?? "";
    const callback = await waitForCallbackUrl(forced.page, () => forced.page.goto(loginPage));
    const tokenRes = await exchangeCode(request, {
      ...client,
      code: callback.searchParams.get("code") ?? "",
      verifier: pkce.verifier,
    });
    expect(tokenRes.status()).toBe(200);
    const { payload } = decodeJwt((await tokenRes.json()).id_token);
    expect(payload.auth_time).toBeGreaterThanOrEqual(startedAt - 1);
    await context.close();
  });
});

test.describe("OIDC login page", () => {
  test("two sign-ins in parallel tabs both complete", async ({ browser, db, isolatedUser, createOidcClient }) => {
    const { clientId } = await createOidcClient();
    const context = await createTestContext(browser);
    await context.addCookies([await createSessionCookie(db, isolatedUser.id)]);

    // Each login's cookie is scoped to its own /oidc/login/{uid}, so the second tab doesn't
    // overwrite the first one's
    const first = await openTab(context, authorizeUrl(clientId));
    const second = await openTab(context, authorizeUrl(clientId));
    for (const tab of [first, second]) {
      const callback = await waitForCallbackUrl(tab.page, () =>
        tab.page.getByRole("button", { name: ALLOW_BUTTON }).click(),
      );
      expect(callback.searchParams.get("code")).toBeTruthy();
    }
    await context.close();
  });

  test("uses the browser's language when the user hasn't chosen one", async ({
    browser,
    db,
    isolatedUser,
    createOidcClient,
  }) => {
    const { clientId } = await createOidcClient();
    const context = await browser.newContext({ locale: "en-US" });
    await context.route(/http:\/\/localhost:3000/, (route) => route.fulfill({ status: 200, body: "Mock Callback" }));
    await context.addCookies([await createSessionCookie(db, isolatedUser.id)]);

    const { page } = await openTab(context, authorizeUrl(clientId));
    await expect(page.getByRole("button", { name: "Allow access" })).toBeVisible();
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    await context.close();
  });
});
