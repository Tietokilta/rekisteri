import { test, expect } from "./fixtures/oidc-client";
import {
  ALLOW_BUTTON,
  authorizeUrl,
  createSessionCookie,
  createTestContext,
  exchangeCode,
  generatePkce,
  getBaseUrl,
  waitForCallbackUrl,
} from "./helpers/oidc";

// A user sees the apps they've connected in their settings and can revoke access. What revoking
// ends (refresh tokens, other apps untouched) is tested in tests/integration/oidc-tokens.test.ts.

test.describe("Connected applications", () => {
  test("revoking an app ends its access and asks for consent again", async ({
    browser,
    db,
    isolatedUser,
    createOidcClient,
    request,
  }) => {
    const client = await createOidcClient({ scopes: ["openid", "profile"] });
    const context = await createTestContext(browser);
    await context.addCookies([await createSessionCookie(db, isolatedUser.id)]);
    const page = await context.newPage();

    // Connect the app and get an access token
    const pkce = generatePkce();
    await page.goto(authorizeUrl(client.clientId, { scope: "openid profile", challenge: pkce.challenge }));
    const callback = await waitForCallbackUrl(page, () => page.getByRole("button", { name: ALLOW_BUTTON }).click());
    const tokenRes = await exchangeCode(request, {
      ...client,
      code: callback.searchParams.get("code") ?? "",
      verifier: pkce.verifier,
    });
    const { access_token: accessToken } = await tokenRes.json();
    const userinfo = () =>
      request.get(`${getBaseUrl()}/oidc/userinfo`, { headers: { authorization: `Bearer ${accessToken}` } });
    expect((await userinfo()).status()).toBe(200);

    // The app is listed in the settings, with the approved scope
    const settings = await context.newPage();
    await settings.goto("/en/settings/applications");
    const row = settings.getByTestId(`grant-row-${client.clientId}`);
    await expect(row).toContainText(client.name);
    await expect(row).toContainText("Profile");

    // Revoke
    await row.getByRole("button", { name: "Revoke access" }).click();
    await expect(row).toBeHidden();
    expect((await userinfo()).status()).toBe(401);

    // Signing in to the app again asks for consent
    const again = await context.newPage();
    await again.goto(authorizeUrl(client.clientId, { scope: "openid profile" }));
    await expect(again.getByRole("button", { name: ALLOW_BUTTON })).toBeVisible();
    await context.close();
  });
});
