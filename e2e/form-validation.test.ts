import { test, expect } from "./fixtures/auth";
import { route } from "../src/lib/ROUTES";
import { waitForHydration } from "./helpers/hydration";

test.describe("Form Validation UX - Reward Early, Validate Late", () => {
  test("should not show validation errors while typing initially", async ({ adminPage }) => {
    await adminPage.goto(route("/[locale=locale]/settings/profile", { locale: "fi" }));
    await waitForHydration(adminPage);

    const firstNamesInput = adminPage.getByTestId("firstNames-input");
    const firstNamesError = adminPage.getByTestId("firstNames-error");

    // Get the original value
    const originalValue = await firstNamesInput.inputValue();

    // Clear the field (this should trigger validation if it were oninput)
    await firstNamesInput.clear();

    // Type a new value character by character
    await firstNamesInput.pressSequentially("T", { delay: 50 });

    // Error should NOT be visible while typing (before blur)
    await expect(firstNamesError).toBeHidden();

    // Continue typing
    await firstNamesInput.pressSequentially("est", { delay: 50 });

    // Still no error while typing
    await expect(firstNamesError).toBeHidden();

    // Restore original value
    await firstNamesInput.fill(originalValue);
  });

  test("should show validation errors on blur for empty required field", async ({ adminPage }) => {
    await adminPage.goto(route("/[locale=locale]/settings/profile", { locale: "fi" }));
    await waitForHydration(adminPage);

    const firstNamesInput = adminPage.getByTestId("firstNames-input");
    const firstNamesError = adminPage.getByTestId("firstNames-error");
    const lastNameInput = adminPage.getByTestId("lastName-input");

    // Get original value
    const originalValue = await firstNamesInput.inputValue();

    // Clear the field
    await firstNamesInput.clear();

    // No error yet (haven't blurred)
    await expect(firstNamesError).toBeHidden();

    // Blur by clicking another field
    await lastNameInput.click();

    // Now error should be visible after blur, in Finnish
    await expect(firstNamesError).toHaveText("Tämä kenttä on pakollinen");
    await expect(firstNamesInput).toHaveAttribute("required");

    // Restore original value
    await firstNamesInput.fill(originalValue);
    await lastNameInput.click(); // Blur to trigger validation
  });

  test("should validate on input after initial validation (reward early)", async ({ adminPage }) => {
    await adminPage.goto(route("/[locale=locale]/settings/profile", { locale: "fi" }));
    await waitForHydration(adminPage);

    const firstNamesInput = adminPage.getByTestId("firstNames-input");
    const firstNamesError = adminPage.getByTestId("firstNames-error");
    const lastNameInput = adminPage.getByTestId("lastName-input");

    // Get original value
    const originalValue = await firstNamesInput.inputValue();

    // Clear the field and blur to trigger initial validation
    await firstNamesInput.clear();
    await lastNameInput.click(); // Blur to trigger validation

    // Error should now be visible
    await expect(firstNamesError).toBeVisible();

    // Now type in the field - error should disappear as we fix it (validates on input now)
    await firstNamesInput.click();
    await firstNamesInput.pressSequentially("Test", { delay: 50 });

    // Error should disappear while typing (reward early - immediate feedback when fixing)
    await expect(firstNamesError).toBeHidden();

    // Restore original value
    await firstNamesInput.fill(originalValue);
    await lastNameInput.click();
  });

  test("should show error again if field becomes invalid after being valid", async ({ adminPage }) => {
    await adminPage.goto(route("/[locale=locale]/settings/profile", { locale: "fi" }));
    await waitForHydration(adminPage);

    const firstNamesInput = adminPage.getByTestId("firstNames-input");
    const firstNamesError = adminPage.getByTestId("firstNames-error");
    const lastNameInput = adminPage.getByTestId("lastName-input");

    // Get original value
    const originalValue = await firstNamesInput.inputValue();

    // Clear, blur to validate, then fix
    await firstNamesInput.clear();
    await lastNameInput.click();
    await expect(firstNamesError).toBeVisible();

    // Fix the error
    await firstNamesInput.fill("Valid");
    await expect(firstNamesError).toBeHidden();

    // Clear again - since we're in "validated" mode, it should show error on input
    await firstNamesInput.clear();

    // Error should appear immediately (validates on input after initial validation)
    await expect(firstNamesError).toBeVisible();

    // Restore original value
    await firstNamesInput.fill(originalValue);
    await lastNameInput.click();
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
