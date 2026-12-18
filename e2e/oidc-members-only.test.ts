import assert from "node:assert";
import { eq } from "drizzle-orm";
import * as table from "#lib/server/db/schema.js";
import { test, expect } from "./fixtures/oidc-client";
import { authorizeUrl, createSessionCookie, createTestContext, openTab, waitForCallbackUrl } from "./helpers/oidc";

// Clients marked members-only turn away users without an active membership. What happens when a
// membership ends after signing in (codes, tokens, the provider session) is tested in
// tests/integration/oidc-session.test.ts.

test.describe("OIDC members-only clients", () => {
  test("a user without a membership is turned away with access_denied", async ({
    browser,
    db,
    isolatedUser,
    createOidcClient,
  }) => {
    const { clientId } = await createOidcClient({ requireActiveMembership: true, scopes: ["openid", "groups"] });
    const board = await db.query.userGroup.findFirst({ where: { slug: "hallitus" } });
    assert(board, "Missing demo group");
    await db
      .update(table.oidcClient)
      .set({ sharedGroupIds: [board.id] })
      .where(eq(table.oidcClient.clientId, clientId));
    const context = await createTestContext(browser);
    await context.addCookies([await createSessionCookie(db, isolatedUser.id)]);

    const { page, reachedCallback } = await openTab(context, authorizeUrl(clientId, { scope: "openid groups" }));
    await expect(page.getByTestId("oidc-members-only")).toBeVisible();
    expect(await page.content()).not.toContain(board.id);
    expect(reachedCallback()).toBe(false);

    const callback = await waitForCallbackUrl(page, () =>
      page.getByRole("button", { name: /Peruuta|Cancel/i }).click(),
    );
    expect(callback.searchParams.get("error")).toBe("access_denied");
    expect(callback.searchParams.get("code")).toBeNull();
    await context.close();
  });
});
