import { test, expect } from "./fixtures/oidc-client";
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
