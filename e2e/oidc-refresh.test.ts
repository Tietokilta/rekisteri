import { test, expect } from "./fixtures/oidc-client";
import * as table from "../src/lib/server/db/schema";
import {
  ALLOW_BUTTON,
  authorizeUrl,
  createSessionCookie,
  createTestContext,
  exchangeCode,
  generatePkce,
  validateTokenResponseFormat,
  waitForCallbackUrl,
} from "./helpers/oidc";

// Refresh tokens need prompt=consent (OIDC Core §11), so the login page shows the consent screen even
// when the user has approved everything already. Refresh grants themselves are tested in
// tests/integration/oidc-tokens.test.ts.

test.describe("OIDC Authorization Code Flow with Refresh Token (E2E)", () => {
  test("prompt=consent shows the consent screen again and returns a refresh token", async ({
    browser,
    db,
    isolatedUser,
    createOidcClient,
    request,
  }) => {
    const scopes = ["openid", "profile", "offline_access"];
    const client = await createOidcClient({ scopes });
    // Without prompt=consent this consent would sign the user in without asking
    await db.insert(table.oidcConsent).values({
      id: crypto.randomUUID(),
      userId: isolatedUser.id,
      clientId: client.clientId,
      scopes,
    });

    const context = await createTestContext(browser);
    await context.addCookies([await createSessionCookie(db, isolatedUser.id)]);
    const page = await context.newPage();
    const pkce = generatePkce();
    await page.goto(
      authorizeUrl(client.clientId, {
        scope: "openid profile offline_access",
        prompt: "consent",
        challenge: pkce.challenge,
      }),
    );

    await expect(page).toHaveURL(/\/oidc\/login\//);
    const callbackUrl = await waitForCallbackUrl(page, () => page.getByRole("button", { name: ALLOW_BUTTON }).click());

    const tokenRes = await exchangeCode(request, {
      ...client,
      code: callbackUrl.searchParams.get("code") ?? "",
      verifier: pkce.verifier,
    });
    expect(tokenRes.status()).toBe(200);
    const tokenData = await tokenRes.json();
    validateTokenResponseFormat(tokenData);
    expect(typeof tokenData.refresh_token).toBe("string");

    await context.close();
  });
});
