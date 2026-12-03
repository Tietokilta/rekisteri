import { expect, type Page } from "@playwright/test";

/**
 * Waits until the sheet (side dialog) with the given title is open and has finished sliding in, and
 * returns it. A click while the sheet is still sliding can be lost: Playwright can find the control
 * stable before the slide starts and then click where it no longer is.
 */
export async function waitForSheet(page: Page, name: string | RegExp) {
  const sheet = page.getByRole("dialog", { name });
  await expect(sheet).toBeVisible();
  await sheet.evaluate((el) => Promise.all(el.getAnimations().map((animation) => animation.finished)));
  return sheet;
}
