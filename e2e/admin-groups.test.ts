import { eq, inArray } from "drizzle-orm";
import { groupAssignment, groupInclusion, userGroup } from "#lib/server/db/schema.js";
import { test as base, expect } from "./fixtures/isolated-user";
import { waitForHydration } from "./helpers/hydration";

const test = base.extend<{ slug: string; pair: { parent: string; child: string } }>({
  pair: async ({ db, slug }, use) => {
    const parent = crypto.randomUUID();
    const child = crypto.randomUUID();
    await db.insert(userGroup).values([
      { id: parent, slug: parent, displayName: "Staff " + slug },
      { id: child, slug: child, displayName: "Board " + slug },
    ]);
    await use({ parent, child });
    await db.delete(groupInclusion).where(inArray(groupInclusion.parentGroupId, [parent, child]));
    await db.delete(groupAssignment).where(inArray(groupAssignment.groupId, [parent, child]));
    await db.delete(userGroup).where(inArray(userGroup.id, [parent, child]));
  },
  slug: async ({ db, isolatedUser }, use) => {
    const slug = crypto.randomUUID();
    await use(slug);
    await db.delete(groupAssignment).where(eq(groupAssignment.userId, isolatedUser.id));
    await db.delete(userGroup).where(eq(userGroup.slug, slug));
  },
});

test("preview group members, archive, restore and remove a member", async ({
  adminPage: page,
  isolatedUser,
  slug,
  readonlyAdminPage,
  isolatedPage,
}) => {
  await page.goto("/en/admin/groups");
  await waitForHydration(page);
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const dialog = page.getByRole("alertdialog");
  await button("New group").click();
  const name = dialog.getByLabel("Display name");
  const slugInput = dialog.getByLabel("Slug", { exact: true });
  await name.fill("Ääni & Yö 2027");
  await expect(slugInput).toHaveValue("aani-yo-2027");
  await slugInput.fill(slug);
  await name.fill("Test group");
  await expect(slugInput).toHaveValue(slug);
  await button("Create").click();
  await expect(page.getByRole("heading", { name: "Test group" })).toBeVisible();
  await button("Edit").click();
  await expect(dialog.getByLabel("Slug", { exact: true })).not.toBeEditable();
  await dialog.getByLabel("Display name").fill("Updated group");
  await dialog.getByLabel("Description").fill("Board members");
  await button("Save").click();
  await expect(page.getByRole("heading", { name: "Updated group" })).toBeVisible();
  await expect(page.getByText("Board members")).toBeVisible();
  await button("Add users").click();
  await dialog.getByLabel(/Paste email/).fill(isolatedUser.email);
  await button("Preview members").click();
  await expect(button("Add to group (1)")).toBeEnabled();
  await button("Cancel").click();
  await expect(dialog).toBeHidden();
  await page.reload();
  await waitForHydration(page);
  await expect(page.getByText("No one is in this group yet.")).toBeVisible();
  await expect(page.getByRole("table")).toBeHidden();
  await button("Add users").click();
  await dialog.getByRole("searchbox").fill(isolatedUser.email);
  await dialog.getByRole("checkbox", { name: /Test User/ }).check();
  await dialog.getByLabel(/Paste email/).fill(`${isolatedUser.email},missing@example.com`);
  await button("Preview members").click();
  await expect(dialog.getByText("Duplicates skipped (1)")).toBeVisible();
  await expect(dialog.getByText("missing@example.com")).toBeVisible();
  await button("Add to group (1)").click();
  const row = page.getByRole("row").filter({ hasText: isolatedUser.email });
  await expect(row).toBeVisible();
  const myGroups = isolatedPage.getByRole("link", { name: "My groups" });
  await isolatedPage.goto("/en/settings/profile");
  await myGroups.click();
  await expect(isolatedPage.getByText("Updated group")).toBeVisible();
  await readonlyAdminPage.goto("/en/admin/groups");
  await expect(readonlyAdminPage.getByRole("link").filter({ hasText: slug })).toContainText("Group members (1)");
  await button("Archive").click();
  await expect(dialog).toContainText(slug);
  await expect(dialog).toContainText("Updated group");
  await dialog.getByRole("button", { name: "Archive" }).click();
  await expect(page.getByText(/Archived. This group grants no access/)).toBeVisible();
  await expect(dialog).toBeHidden();
  await isolatedPage.reload();
  await expect(myGroups).toHaveCount(0);
  await expect(isolatedPage.getByText("Updated group")).toHaveCount(0);
  await button("Restore").click();
  await dialog.getByRole("button", { name: "Restore" }).click();
  await expect(button("Add users")).toBeVisible();
  await readonlyAdminPage.goto(page.url());
  await expect(readonlyAdminPage.getByRole("table")).toContainText(isolatedUser.email);
  await expect(readonlyAdminPage.getByRole("button", { name: "Add users" })).toBeHidden();
  const response = await isolatedPage.goto(page.url());
  expect(response?.status()).toBe(404);
  await row.getByRole("button", { name: "Remove" }).click();
  await dialog.getByRole("button", { name: "Remove" }).click();
  await expect(page.getByText("No one is in this group yet.")).toBeVisible();
  await expect(row).toHaveCount(0);
  await expect(button("Add users")).toBeVisible();
  await readonlyAdminPage.reload();
  await expect(readonlyAdminPage.getByText("No one is in this group yet.")).toBeVisible();
  await expect(readonlyAdminPage.getByRole("button", { name: "Add users" })).toBeHidden();
  await isolatedPage.goto("/en/settings/profile");
  await expect(myGroups).toHaveCount(0);
});

test("an archived group keeps its slug", async ({ db, slug, adminPage: page }) => {
  await db.insert(userGroup).values({ id: crypto.randomUUID(), slug, displayName: "Reserved", archivedAt: new Date() });
  await page.goto("/en/admin/groups");
  await waitForHydration(page);
  await page.getByRole("button", { name: "New group" }).click();
  const dialog = page.getByRole("alertdialog");
  await dialog.getByLabel("Slug", { exact: true }).fill(slug);
  await dialog.getByLabel("Display name").fill("Another group");
  await dialog.getByRole("button", { name: "Create" }).click();
  await expect(dialog.getByRole("alert")).toHaveText("This slug is already in use.");
});

test("dismissing the removal preview keeps the assignment active", async ({
  adminPage: page,
  db,
  isolatedUser,
  slug,
}) => {
  const id = crypto.randomUUID();
  await db.insert(userGroup).values({ id, slug, displayName: "Board" });
  await db.insert(groupAssignment).values({ id, groupId: id, userId: isolatedUser.id });
  await page.goto(`/en/admin/groups/${id}`);
  await waitForHydration(page);
  const dialog = page.getByRole("alertdialog");
  const row = page.getByRole("row").filter({ hasText: isolatedUser.email });
  await row.getByRole("button", { name: "Remove" }).click();
  await expect(dialog.getByRole("button", { name: "Remove" })).toBeEnabled();
  const assignment = () => db.query.groupAssignment.findFirst({ where: { id } });
  expect(await assignment()).toMatchObject({ userId: isolatedUser.id, groupId: id });
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(dialog).toBeHidden();
  await page.reload();
  await expect(row).toBeVisible();
  expect(await assignment()).toMatchObject({ userId: isolatedUser.id, groupId: id });
  await expect(
    db.query.auditLog.findMany({ where: { targetId: id, action: "group_assignment.delete" } }),
  ).resolves.toHaveLength(0);
});

test("direct membership is opt-in when an address is already inherited", async ({
  db,
  slug,
  pair,
  adminPage: page,
  isolatedUser,
}) => {
  await db.insert(groupInclusion).values({ id: slug, parentGroupId: pair.parent, childGroupId: pair.child });
  await db.insert(groupAssignment).values({ id: slug, groupId: pair.child, userId: isolatedUser.id });
  await page.goto(`/en/admin/groups/${pair.parent}`);
  await waitForHydration(page);
  await page.getByRole("button", { name: "Add users" }).click();
  const dialog = page.getByRole("alertdialog");
  await dialog.getByLabel(/Paste email/).fill(isolatedUser.email);
  await dialog.getByRole("button", { name: "Preview members" }).click();
  const submit = dialog.getByRole("button", { name: /Add to group/ });
  await expect(submit).toBeDisabled();
  await dialog.getByRole("checkbox", { name: /directly/ }).check();
  await submit.click();
  const row = page.getByRole("row").filter({ hasText: isolatedUser.email });
  await expect(row).toContainText("Direct and via Board");
  await row.getByRole("button", { name: "Remove" }).click();
  await expect(dialog).toContainText("Membership will continue through Board");
  await dialog.getByRole("button", { name: "Remove" }).click();
  await expect(row).toContainText("Via Board");
});

test("the seeded board is included in Hallinto without duplicate assignments", async ({
  adminPage: page,
  adminUser,
}) => {
  await page.goto("/en/admin/groups");
  const staff = page.getByRole("link").filter({ hasText: "Hallinto" });
  await expect(staff).toContainText("Group members (40)");
  await staff.click();
  const row = page.getByRole("row").filter({ hasText: adminUser.email });
  await expect(row.getByRole("link", { name: "Hallitus" })).toBeVisible();
  await expect(row.getByRole("button", { name: "Remove" })).toHaveCount(0);
  await page.goto("/en/settings/groups");
  await expect(page.getByRole("listitem").filter({ hasText: "Hallinto" })).toContainText("Via Hallitus");
});

test("include and unlink a group without changing the source roster", async ({
  db,
  isolatedUser,
  adminPage: page,
  readonlyAdminPage,
  pair,
  slug,
}) => {
  await db.insert(groupAssignment).values({ id: slug, groupId: pair.child, userId: isolatedUser.id });
  const parent = `/en/admin/groups/${pair.parent}`;
  await page.goto(parent);
  await waitForHydration(page);
  const dialog = page.getByRole("alertdialog");
  await page.getByRole("button", { name: "Include group" }).click();
  await dialog.getByRole("searchbox").fill(slug);
  const option = dialog.getByRole("radio");
  await expect(option).toHaveCount(1);
  await option.check();
  await dialog.getByRole("button", { name: "Include group" }).click();
  const row = page.getByRole("row").filter({ hasText: isolatedUser.email });
  await expect(row).toContainText("Via Board");
  await readonlyAdminPage.goto(page.url());
  await expect(readonlyAdminPage.getByRole("heading", { name: "Included groups" })).toBeVisible();
  await expect(readonlyAdminPage.getByRole("button", { name: "Unlink" })).toHaveCount(0);
  await row.getByRole("link", { name: /Board/ }).click();
  await expect(page.getByRole("link", { name: /Staff/ })).toBeVisible();
  await page.getByRole("button", { name: "Include group" }).click();
  await dialog.getByRole("searchbox").fill(slug);
  await expect(dialog.getByText("No available groups found.")).toBeVisible();
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await page.getByRole("link", { name: /Staff/ }).click();
  await page.getByRole("button", { name: "Unlink" }).click();
  await expect(dialog.getByRole("heading")).toContainText(`(${pair.child})`);
  await dialog.getByRole("button", { name: "Unlink" }).click();
  await expect(page.getByText("No one is in this group yet.")).toBeVisible();
  await page.goto(`/en/admin/groups/${pair.child}`);
  await expect(row).toContainText(isolatedUser.email);
});
