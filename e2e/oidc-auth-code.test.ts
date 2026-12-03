import { test, expect } from "./fixtures/oidc-client";
import {
  ALLOW_BUTTON,
  authorizeUrl,
  createSessionCookie,
  createTestContext,
  exchangeCode,
  generatePkce,
  validateIdTokenSecurityAndClaims,
  validateTokenResponseFormat,
  waitForCallbackUrl,
} from "./helpers/oidc";

// The browser half of the authorization code flow: login page, consent screen, redirect back to the
// app. Protocol rules (code reuse, refresh, sessions, discovery) are in tests/integration/oidc-*.test.ts.

test.describe("OIDC Authorization Code Flow (E2E)", () => {
  test("signing in and approving the consent screen returns a code the app can exchange", async ({
    browser,
    db,
    isolatedUser,
    createOidcClient,
    request,
  }) => {
    const client = await createOidcClient({ scopes: ["openid", "profile", "email"] });
    const context = await createTestContext(browser);
    const page = await context.newPage();
    const pkce = generatePkce();

    await page.goto(
      authorizeUrl(client.clientId, { scope: "openid profile", state: "state1", challenge: pkce.challenge }),
    );
    await expect(page).toHaveURL(/\/oidc\/login\//);

    // The user signs in, and the login page shows the consent screen
    await context.addCookies([await createSessionCookie(db, isolatedUser.id)]);
    await page.reload();
    const callbackUrl = await waitForCallbackUrl(page, () => page.getByRole("button", { name: ALLOW_BUTTON }).click());
    const code = callbackUrl.searchParams.get("code");
    expect(code).toBeTruthy();
    expect(callbackUrl.searchParams.get("state")).toBe("state1");

    const tokenRes = await exchangeCode(request, { ...client, code: code ?? "", verifier: pkce.verifier });
    expect(tokenRes.status()).toBe(200);
    const tokenData = await tokenRes.json();
    validateTokenResponseFormat(tokenData);
    expect(tokenData.refresh_token).toBeUndefined();
    // The client may use the email scope but didn't ask for it, so it isn't granted
    expect(tokenData.scope).toBe("openid profile");
    validateIdTokenSecurityAndClaims(tokenData.id_token, client.clientId, isolatedUser.id);

    await context.close();
  });
});
