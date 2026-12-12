import { test, expect } from "./fixtures/db";
import { waitForHydration } from "./helpers/hydration";

// Every test saves the single app_customization row, so run them in order on one worker
test.describe.configure({ mode: "default" });

test.describe("App Customization", () => {
  // The audit diff of a save is tested in tests/integration/customization-update.test.ts
  test("saved settings show on the public pages", async ({ adminPage }) => {
    await adminPage.goto("/en/admin/settings");
    await waitForHydration(adminPage);

    const suffix = Math.random().toString(36).slice(7);
    const newAppName = `Test Registry ${suffix}`;
    const newAccentColor = `#${crypto.randomUUID().slice(0, 6)}`;
    const newOrgLegalName = `Test Organization ry ${suffix}`;
    const newBusinessId = "1234567-8";
    const newContact = "test@example.com";
    const rulesUrlFi = `https://example.com/saannot-${suffix}`;
    const rulesUrlEn = `https://example.com/rules-${suffix}`;

    // Fields on three tabs, saved together
    await adminPage.fill("#appNameEN", newAppName);
    await adminPage.getByRole("checkbox", { name: "Use custom accent color" }).check();
    await adminPage.fill("#accentColor", newAccentColor);

    await adminPage.getByTestId("tab-organization").click();
    await adminPage.fill("#orgNameEN", `Test Organization ${suffix}`);
    await adminPage.fill("#orgLegalNameEN", newOrgLegalName);
    await adminPage.fill("#businessId", newBusinessId);
    await adminPage.fill("#overseerContact", newContact);

    await adminPage.getByTestId("tab-resignation").click();
    await adminPage.fill("#rulesUrlFi", rulesUrlFi);
    await adminPage.fill("#rulesUrlEn", rulesUrlEn);

    await adminPage.getByTestId("save-customizations").click();
    await expect(adminPage.getByText("Settings updated successfully")).toBeVisible();

    // App name and accent color
    await adminPage.goto("/en");
    await expect(adminPage).toHaveTitle(new RegExp(newAppName));
    // The style tag is injected via {@html} in +layout.svelte
    await expect(async () => {
      const styles = await adminPage.evaluate(() => {
        const styleTags = Array.from(document.querySelectorAll("style"));
        return styleTags.map((s) => s.textContent).join("\n");
      });
      expect(styles).toContain(`--primary: ${newAccentColor}`);
    }).toPass({ timeout: 5000 });

    // Organization details in the footer
    await adminPage.goto("/en/privacy-policy");
    await expect(adminPage.locator("footer")).toContainText(newOrgLegalName);
    await expect(adminPage.locator("footer")).toContainText(newBusinessId);
    await expect(adminPage.locator("footer")).toContainText(newContact);

    // Rules links on the purchase page in both languages
    await adminPage.goto("/fi/new");
    const rulesLinkFi = adminPage.locator('a[target="_blank"]', { hasText: /killan säännöissä/i });
    await expect(rulesLinkFi).toHaveAttribute("href", rulesUrlFi);
    await adminPage.goto("/en/new");
    const rulesLinkEn = adminPage.locator('a[target="_blank"]', { hasText: /guild bylaws/i });
    await expect(rulesLinkEn).toHaveAttribute("href", rulesUrlEn);
  });

  test("saving with an invalid field on another tab switches to that tab and shows the error", async ({
    adminPage,
  }) => {
    await adminPage.goto("/en/admin/settings");

    await adminPage.getByTestId("tab-resignation").click();
    await adminPage.fill("#rulesUrlEn", "not a url");

    await adminPage.getByTestId("tab-branding").click();
    await expect(adminPage.locator("#rulesUrlEn")).toBeHidden();

    await adminPage.getByTestId("save-customizations").click();

    await expect(adminPage.getByTestId("tab-resignation")).toHaveAttribute("data-state", "active");
    await expect(adminPage.locator("#rulesUrlEn")).toBeVisible();
    await expect(adminPage.locator("#rulesUrlEn")).toHaveValue("not a url");
    await expect(adminPage.getByTestId("rulesUrlEn-error")).toBeVisible();
    await expect(adminPage.locator("#rulesUrlEn")).toBeFocused();
    await expect(adminPage.locator("text=/Failed to update settings/").first()).toBeVisible();

    // Saving again with the same error after leaving the tab jumps back again
    await adminPage.getByTestId("tab-branding").click();
    await expect(adminPage.locator("#rulesUrlEn")).toBeHidden();
    await adminPage.getByTestId("save-customizations").click();

    await expect(adminPage.getByTestId("tab-resignation")).toHaveAttribute("data-state", "active");
    await expect(adminPage.locator("#rulesUrlEn")).toBeFocused();
  });

  test("an empty privacy policy focuses its editor, or the Edit toggle in preview mode", async ({ adminPage }) => {
    await adminPage.goto("/en/admin/settings");

    await adminPage.getByTestId("tab-privacy-policy").click();
    await adminPage.fill("#privacyPolicyFI", "");
    await adminPage.getByTestId("tab-branding").click();
    await adminPage.getByTestId("save-customizations").click();

    await expect(adminPage.getByTestId("tab-privacy-policy")).toHaveAttribute("data-state", "active");
    await expect(adminPage.locator("#privacyPolicyFI")).toBeFocused();

    // The FI editor comes first on the tab
    await adminPage.getByRole("radio", { name: "Preview" }).first().click();
    await expect(adminPage.locator("#privacyPolicyFI")).toBeHidden();
    await adminPage.getByTestId("tab-branding").click();
    await adminPage.getByTestId("save-customizations").click();

    await expect(adminPage.getByTestId("tab-privacy-policy")).toHaveAttribute("data-state", "active");
    await expect(adminPage.getByRole("radio", { name: "Edit" }).first()).toBeFocused();
  });

  test("errors from an earlier visit don't replay when returning to the page", async ({ adminPage }) => {
    // Fake timers let the test skip past the error toast instead of waiting for it to hide
    await adminPage.clock.install();
    await adminPage.goto("/en/admin/settings");

    await adminPage.getByTestId("tab-resignation").click();
    await adminPage.fill("#rulesUrlEn", "not a url");
    await adminPage.getByTestId("save-customizations").click();
    const errorToast = adminPage.locator("text=/Failed to update settings/");
    await expect(errorToast).toBeVisible();
    await adminPage.clock.fastForward(10_000);
    await expect(errorToast).toBeHidden();

    // Client-side navigation keeps the remote form instance (and its issues) alive
    await adminPage.locator('a[href="/en/admin/members"]').first().click();
    await expect(adminPage).toHaveURL(/\/en\/admin\/members/);
    await adminPage.goBack();
    await expect(adminPage).toHaveURL(/\/en\/admin\/settings/);

    await expect(adminPage.getByTestId("tab-branding")).toHaveAttribute("data-state", "active");
    await expect(adminPage.locator("#rulesUrlEn")).toBeHidden();
    await expect(errorToast).toBeHidden();
  });

  test("a new client-side error wins over a stale server-side one", async ({ adminPage }) => {
    await adminPage.goto("/en/admin/settings");

    // Passes the client-side schema but the server rejects invalid UTF-8
    await adminPage.setInputFiles("#logo", {
      name: "broken.svg",
      mimeType: "image/svg+xml",
      buffer: Buffer.from([0xff, 0xfe, 0xfd]),
    });
    await adminPage.getByTestId("save-customizations").click();
    await expect(adminPage.locator("text=/Must be a valid UTF-8 SVG image/")).toBeVisible();

    // Kit keeps the logo error until the next server response, which a failing preflight never sends
    await adminPage.setInputFiles("#logo", []);
    await adminPage.getByTestId("tab-resignation").click();
    await adminPage.fill("#rulesUrlEn", "not a url");
    await adminPage.getByTestId("tab-organization").click();
    await adminPage.getByTestId("save-customizations").click();

    await expect(adminPage.getByTestId("tab-resignation")).toHaveAttribute("data-state", "active");
    await expect(adminPage.locator("#rulesUrlEn")).toBeFocused();
  });

  test("a stale server-side error is still ignored after leaving and returning to the page", async ({ adminPage }) => {
    await adminPage.goto("/en/admin/settings");

    await adminPage.setInputFiles("#logo", {
      name: "broken.svg",
      mimeType: "image/svg+xml",
      buffer: Buffer.from([0xff, 0xfe, 0xfd]),
    });
    await adminPage.getByTestId("save-customizations").click();
    await expect(adminPage.locator("text=/Must be a valid UTF-8 SVG image/")).toBeVisible();

    // Client-side navigation keeps the remote form instance (and the server's logo error) alive
    await adminPage.locator('a[href="/en/admin/members"]').first().click();
    await expect(adminPage).toHaveURL(/\/en\/admin\/members/);
    await adminPage.goBack();
    await expect(adminPage).toHaveURL(/\/en\/admin\/settings/);

    await adminPage.getByTestId("tab-resignation").click();
    await adminPage.fill("#rulesUrlEn", "not a url");
    await adminPage.getByTestId("tab-organization").click();
    await adminPage.getByTestId("save-customizations").click();

    await expect(adminPage.getByTestId("tab-resignation")).toHaveAttribute("data-state", "active");
    await expect(adminPage.locator("#rulesUrlEn")).toBeFocused();
  });

  test("a network error after a server-side validation error doesn't replay the old error", async ({ adminPage }) => {
    // Fake timers let the test skip past the error toast instead of waiting for it to hide
    await adminPage.clock.install();
    await adminPage.goto("/en/admin/settings");

    await adminPage.setInputFiles("#logo", {
      name: "broken.svg",
      mimeType: "image/svg+xml",
      buffer: Buffer.from([0xff, 0xfe, 0xfd]),
    });
    await adminPage.getByTestId("save-customizations").click();
    const errorToast = adminPage.locator("text=/Failed to update settings/");
    await expect(errorToast).toBeVisible();
    await adminPage.clock.fastForward(10_000);
    await expect(errorToast).toBeHidden();

    await adminPage.setInputFiles("#logo", []);
    await adminPage.getByTestId("tab-organization").click();
    await adminPage.route("**/_app/remote/**", (route) => route.abort());
    await adminPage.getByTestId("save-customizations").click();

    await expect(errorToast).toHaveCount(1);
    await expect(adminPage.getByTestId("tab-organization")).toHaveAttribute("data-state", "active");
    await expect(adminPage.locator("#logo")).not.toBeFocused();
  });

  test("a successful save after a server-side validation error stays on the current tab", async ({ adminPage }) => {
    await adminPage.goto("/en/admin/settings");

    // Passes the client-side schema (SVG name and type, small size) but the server rejects invalid UTF-8
    await adminPage.setInputFiles("#logo", {
      name: "broken.svg",
      mimeType: "image/svg+xml",
      buffer: Buffer.from([0xff, 0xfe, 0xfd]),
    });
    await adminPage.getByTestId("save-customizations").click();
    await expect(adminPage.locator("text=/Must be a valid UTF-8 SVG image/")).toBeVisible();

    await adminPage.setInputFiles("#logo", []);
    await adminPage.getByTestId("tab-organization").click();
    await adminPage.getByTestId("save-customizations").click();

    await expect(
      adminPage.locator("text=/Settings updated successfully|Asetukset tallennettu onnistuneesti/"),
    ).toBeVisible();
    await expect(adminPage.getByTestId("tab-organization")).toHaveAttribute("data-state", "active");
  });

  test("readonly admin cannot update customizations", async ({ readonlyAdminPage }) => {
    await readonlyAdminPage.goto("/en/admin/settings");

    // Check if a warning banner is present
    await expect(
      readonlyAdminPage.locator("text=/You have read-only access|Sinulla on vain lukuoikeus/"),
    ).toBeVisible();

    await expect(readonlyAdminPage.getByTestId("save-customizations")).toBeDisabled();
  });
});
