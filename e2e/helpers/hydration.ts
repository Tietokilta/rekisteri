import type { Page } from "@playwright/test";

/**
 * Waits until Svelte has hydrated the page (the root layouts mark <html> on mount).
 * Server-rendered buttons are visible before their click handlers exist, so use this
 * after a full page load when the next step needs JavaScript (sheets, dialogs, client validation).
 */
export async function waitForHydration(page: Page) {
  await page.locator("html[data-hydrated]").waitFor({ state: "attached" });
}
