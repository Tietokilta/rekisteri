import { test, expect } from "./fixtures/auth";
import { route } from "../src/lib/ROUTES";
import { waitForHydration } from "./helpers/hydration";

// Nothing is saved in these tests: they only edit the field and read the inline error
test.describe("Form Validation UX - Reward Early, Validate Late", () => {
  test("validates on blur first, then on every input", async ({ adminPage }) => {
    await adminPage.goto(route("/[locale=locale]/settings/profile", { locale: "fi" }));
    await waitForHydration(adminPage);

    const firstNamesInput = adminPage.getByTestId("firstNames-input");
    const firstNamesError = adminPage.getByTestId("firstNames-error");
    const lastNameInput = adminPage.getByTestId("lastName-input");
    await expect(firstNamesInput).toHaveAttribute("required");

    // No error while typing before the first blur, even when the field was empty in between
    await firstNamesInput.clear();
    await firstNamesInput.pressSequentially("T", { delay: 50 });
    await expect(firstNamesError).toBeHidden();
    await firstNamesInput.clear();
    await expect(firstNamesError).toBeHidden();

    // Leaving it empty shows the localized error
    await lastNameInput.click();
    await expect(firstNamesError).toHaveText("Tämä kenttä on pakollinen");

    // From then on it validates as you type: fixing it clears the error at once...
    await firstNamesInput.click();
    await firstNamesInput.pressSequentially("Test", { delay: 50 });
    await expect(firstNamesError).toBeHidden();

    // ...and emptying it again shows the error without a blur
    await firstNamesInput.clear();
    await expect(firstNamesError).toBeVisible();
  });

  test("should show the localized error when saving an empty field without touching it", async ({ adminPage }) => {
    await adminPage.goto(route("/[locale=locale]/settings/profile", { locale: "fi" }));
    await waitForHydration(adminPage);

    // Empty the field without focusing it, as for a new user's blank profile
    await adminPage.getByTestId("firstNames-input").evaluate((input: HTMLInputElement) => {
      input.value = "";
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await adminPage.getByRole("button", { name: "Tallenna" }).click();

    // The browser's own required-field bubble would block the submit and skip this
    await expect(adminPage.getByTestId("firstNames-error")).toHaveText("Tämä kenttä on pakollinen");

    // Focus moves to the invalid field, and fixing it clears the error without a blur
    const firstNamesInput = adminPage.getByTestId("firstNames-input");
    await expect(firstNamesInput).toBeFocused();
    await expect(firstNamesInput).toHaveAccessibleDescription("Tämä kenttä on pakollinen");
    await firstNamesInput.pressSequentially("Test");
    await expect(adminPage.getByTestId("firstNames-error")).toBeHidden();
  });
});
