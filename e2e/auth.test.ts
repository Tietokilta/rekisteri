import { test, expect } from "./fixtures/auth";
import { route } from "../src/lib/ROUTES";
import { waitForHydration } from "./helpers/hydration";

test.describe("Authentication", () => {
  test("admin page fixture can access admin members page", async ({ adminPage }) => {
    // Navigate to admin members page which requires authentication
    await adminPage.goto(route("/[locale=locale]/admin/members", { locale: "fi" }));
    await waitForHydration(adminPage);

    // Verify we're on the admin members page (handles i18n routes)
    // and not redirected to sign-in page
    await expect(adminPage).toHaveURL(/\/(fi|en)\/(hallinta\/jasenet|admin\/members)/);
    await expect(adminPage).not.toHaveURL(/sign-in|kirjaudu/);
  });

  test("authenticated admin can see dashboard on home page", async ({ adminPage }) => {
    await adminPage.goto(route("/[locale=locale]", { locale: "fi" }));
    await waitForHydration(adminPage);

    // Verify we're not redirected to sign-in
    await expect(adminPage).not.toHaveURL(/sign-in|kirjaudu/);

    // The dashboard shows MembershipCard (Jäsenyystila), ProfileIncompleteCard (Täydennä profiilisi),
    // or the onboarding checklist (Hae jäsenyyttä) for users who have never had a membership
    // Using getByText with regex
    await expect(adminPage.getByText(/Jäsenyystila|Täydennä profiilisi|Hae jäsenyyttä/)).toBeVisible();
  });

  test("user info form refreshes displayed data after save", async ({ adminPage }) => {
    // Navigate to profile settings page where the form now lives
    await adminPage.goto(route("/[locale=locale]/settings/profile", { locale: "fi" }));
    await waitForHydration(adminPage);

    // Find the form inputs
    const firstNamesInput = adminPage.locator('input[autocomplete="given-name"]');
    const lastNameInput = adminPage.locator('input[autocomplete="family-name"]');

    // Get original values
    const originalFirstNames = await firstNamesInput.inputValue();
    const originalLastName = await lastNameInput.inputValue();

    // Change the name
    const newFirstNames = "TestFirst";
    const newLastName = "TestLast";
    await firstNamesInput.fill(newFirstNames);
    await lastNameInput.fill(newLastName);

    // Submit the form using semantic selector
    const saveButton = adminPage.getByRole("button", { name: /Tallenna/i });
    await saveButton.click();

    // Wait for success toast
    await expect(adminPage.getByText(/Tallennettu/i)).toBeVisible({ timeout: 5000 });

    // Verify form inputs still have the new values
    await expect(firstNamesInput).toHaveValue(newFirstNames);
    await expect(lastNameInput).toHaveValue(newLastName);

    // Let the first toast disappear so the next assertion observes the second save.
    await expect(adminPage.getByText(/Tallennettu/i)).toBeHidden({ timeout: 10_000 });

    // Restore original values
    await firstNamesInput.fill(originalFirstNames);
    await lastNameInput.fill(originalLastName);
    await saveButton.click();

    // Wait for success toast
    await expect(adminPage.getByText(/Tallennettu/i)).toBeVisible({ timeout: 5000 });

    // Verify values are restored
    await expect(firstNamesInput).toHaveValue(originalFirstNames);
    await expect(lastNameInput).toHaveValue(originalLastName);
  });
});
