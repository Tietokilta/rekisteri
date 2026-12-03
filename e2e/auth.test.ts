import { test, expect } from "./fixtures/isolated-user";
import { route } from "../src/lib/ROUTES";
import { waitForHydration } from "./helpers/hydration";

test.describe("Authentication", () => {
  // Signing in itself is covered by the onboarding and passkey tests
  test("user info form refreshes displayed data after save", async ({ isolatedPage }) => {
    // Navigate to profile settings page where the form now lives
    await isolatedPage.goto(route("/[locale=locale]/settings/profile", { locale: "fi" }));
    await waitForHydration(isolatedPage);

    // Find the form inputs
    const firstNamesInput = isolatedPage.locator('input[autocomplete="given-name"]');
    const lastNameInput = isolatedPage.locator('input[autocomplete="family-name"]');

    // Change the name
    const newFirstNames = "TestFirst";
    const newLastName = "TestLast";
    await firstNamesInput.fill(newFirstNames);
    await lastNameInput.fill(newLastName);

    // Submit the form using semantic selector
    const saveButton = isolatedPage.getByRole("button", { name: /Tallenna/i });
    await saveButton.click();

    // Wait for success toast
    await expect(isolatedPage.getByText(/Tallennettu/i)).toBeVisible({ timeout: 5000 });

    // Verify form inputs still have the new values
    await expect(firstNamesInput).toHaveValue(newFirstNames);
    await expect(lastNameInput).toHaveValue(newLastName);
  });
});
