import { test, expect } from "./fixtures/auth";

/**
 * Read-only admins can open the admin pages but see no write controls, and the import page is
 * hidden from them. That the server refuses their writes is tested in
 * tests/integration/admin-write-guards.test.ts.
 */

test("read-only admin sees admin pages without write controls", async ({ readonlyAdminPage: page }) => {
  await page.goto("/fi/admin/members");
  await expect(page.getByTestId("admin-members-page")).toBeVisible();
  await expect(page.getByRole("table")).toBeVisible();
  await expect(page.getByTestId("add-member-button")).toBeHidden();
  await expect(page.getByTestId("import-members-button")).toBeHidden();
  await expect(page.getByTestId("select-all-checkbox")).toBeHidden();

  await page.goto("/fi/admin/memberships");
  await expect(page.getByTestId("admin-memberships-page")).toBeVisible();
  await expect(page.getByTestId("create-membership-button")).toBeHidden();

  await page.goto("/fi/admin/membership-types");
  await expect(page.getByTestId("admin-membership-types-page")).toBeVisible();
  await expect(page.getByTestId("create-membership-type-button")).toBeHidden();

  await page.goto("/fi/admin/users");
  await expect(page.getByTestId("admin-users-page")).toBeVisible();
  await expect(page.getByRole("table").first()).toBeVisible();
  await expect(page.getByTestId("actions-column")).toBeHidden();
  await expect(page.getByTestId("role-selector")).toBeHidden();

  await page.goto("/fi/admin/members/import");
  await expect(page.getByText("Sivua ei löytynyt")).toBeVisible();
  await expect(page.getByTestId("import-members-page")).toBeHidden();
});

// The same controls for a full admin, so the read-only checks above can't pass on a broken page
test("full admin sees the write controls", async ({ adminPage: page }) => {
  await page.goto("/fi/admin/members");
  await expect(page.getByTestId("add-member-button")).toBeVisible();
  await expect(page.getByTestId("import-members-button")).toBeVisible();
  await expect(page.getByTestId("select-all-checkbox")).toBeVisible();

  await page.goto("/fi/admin/memberships");
  await expect(page.getByTestId("create-membership-button")).toBeVisible();

  await page.goto("/fi/admin/membership-types");
  await expect(page.getByTestId("create-membership-type-button")).toBeVisible();

  await page.goto("/fi/admin/users");
  await expect(page.getByTestId("actions-column").first()).toBeVisible();
  await expect(page.getByTestId("role-selector").first()).toBeVisible();

  await page.goto("/fi/admin/members/import");
  await expect(page.getByTestId("import-members-page")).toBeVisible();
});
