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
  const row = page.getByRole("row").filter({ hasText: slug });

  // Creating a group opens the two-tab members modal on the Add members tab
  await button("New group").click();
  const name = dialog.getByLabel("Display name");
  const slugInput = dialog.getByLabel("Slug", { exact: true });
  await name.fill("Ääni & Yö 2027");
  await expect(slugInput).toHaveValue("aani-yo-2027");
  await slugInput.fill(slug);
  await name.fill("Test group");
  await expect(slugInput).toHaveValue(slug);
  await button("Create").click();
  await expect(dialog.getByRole("tab", { name: "Add members (0)" })).toHaveAttribute("aria-selected", "true");
  await expect(dialog.getByRole("tab", { name: "Remove members (0)" })).toBeVisible();
  await dialog.getByLabel(/Paste email/).fill(isolatedUser.email);
  await expect(dialog.getByRole("tab", { name: "Add members (1)" })).toBeVisible();
  await dialog.getByRole("button", { name: "Preview", exact: true }).click();
  const previewDialog = page.getByRole("alertdialog", { name: "Preview changes" });
  await expect(previewDialog.getByRole("button", { name: "Apply changes (1)" })).toBeEnabled();
  await previewDialog.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(previewDialog).toBeHidden();
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(dialog).toBeHidden();

  // Edit group details inline from the table
  await expect(row).toContainText("Test group");
  await expect(row.getByRole("cell", { name: "0", exact: true })).toBeVisible();
  await row.getByRole("button", { name: "Edit" }).click();
  await expect(dialog.getByLabel("Slug", { exact: true })).not.toBeEditable();
  await dialog.getByLabel("Display name").fill("Updated group");
  await dialog.getByLabel("Description").fill("Board members");
  await button("Save").click();
  await expect(row).toContainText("Updated group");
  await expect(row).toContainText("Board members");

  // Open members modal, verify empty, then add a member via Add members tab + separate preview modal
  await row.getByRole("button", { name: "Group members" }).click();
  await expect(dialog.getByText("No one is in this group yet.")).toBeVisible();
  await dialog.getByRole("tab", { name: "Add members (0)" }).click();
  await dialog.getByRole("searchbox").fill(isolatedUser.email);
  await dialog.getByRole("checkbox", { name: /Test User/ }).check();
  await dialog.getByLabel(/Paste email/).fill(`${isolatedUser.email},missing@example.com`);
  await expect(dialog.getByRole("tab", { name: "Add members (3)" })).toBeVisible();
  await dialog.getByRole("button", { name: "Preview", exact: true }).click();
  await expect(previewDialog.getByText("Duplicates skipped (1)")).toBeVisible();
  await expect(previewDialog.getByText("missing@example.com")).toBeVisible();
  await previewDialog.getByRole("button", { name: "Apply changes (1)" }).click();
  await expect(previewDialog).toBeHidden();
  await expect(dialog).toBeHidden();
  await expect(row.getByRole("cell", { name: "1", exact: true })).toBeVisible();

  const myGroups = isolatedPage.getByRole("link", { name: "My groups" });
  await isolatedPage.goto("/en/settings/profile");
  await myGroups.click();
  await expect(isolatedPage.getByText("Updated group")).toBeVisible();

  // Read-only admin can inspect members in the modal but cannot edit, archive, add or remove
  await readonlyAdminPage.goto("/en/admin/groups");
  await waitForHydration(readonlyAdminPage);
  const readonlyRow = readonlyAdminPage.getByRole("row").filter({ hasText: slug });
  await expect(readonlyRow.getByRole("cell", { name: "1", exact: true })).toBeVisible();
  await expect(readonlyRow.getByRole("button", { name: "Edit" })).toBeHidden();
  await expect(readonlyRow.getByRole("button", { name: "Archive" })).toBeHidden();
  await readonlyRow.getByRole("button", { name: "Group members" }).click();
  const readonlyDialog = readonlyAdminPage.getByRole("alertdialog");
  await expect(readonlyDialog.getByText(isolatedUser.email)).toBeVisible();
  await expect(readonlyDialog.getByRole("tab", { name: /Add members/ })).toBeDisabled();
  await expect(readonlyDialog.getByRole("checkbox")).toHaveCount(0);

  // Archive and restore from the groups list
  await row.getByRole("button", { name: "Archive" }).click();
  await expect(dialog).toContainText(slug);
  await expect(dialog).toContainText("Updated group");
  await dialog.getByRole("button", { name: "Archive" }).click();
  await expect(dialog).toBeHidden();
  await expect(row).toBeHidden();
  await isolatedPage.reload();
  await expect(myGroups).toHaveCount(0);
  await expect(isolatedPage.getByText("Updated group")).toHaveCount(0);

  await page.getByRole("button", { name: /Archived/ }).click();
  await expect(row).toBeVisible();
  await row.getByRole("button", { name: "Restore" }).click();
  await dialog.getByRole("button", { name: "Restore" }).click();
  await expect(dialog).toBeHidden();
  await expect(row).toBeVisible();

  const response = await isolatedPage.goto("/en/admin/groups");
  expect(response?.status()).toBe(404);

  // Remove member from the Remove members tab via separate preview modal
  await row.getByRole("button", { name: "Group members" }).click();
  await dialog.getByRole("checkbox", { name: /Test User/ }).check();
  await expect(dialog.getByRole("tab", { name: "Remove members (1)" })).toBeVisible();
  await dialog.getByRole("button", { name: "Preview", exact: true }).click();
  await expect(previewDialog.getByText("Members to remove (1)")).toBeVisible();
  await previewDialog.getByRole("button", { name: "Apply changes (1)" }).click();
  await expect(previewDialog).toBeHidden();
  await expect(dialog).toBeHidden();
  await expect(row.getByRole("cell", { name: "0", exact: true })).toBeVisible();

  await isolatedPage.goto("/en/settings/profile");
  await expect(myGroups).toHaveCount(0);
});

test("an outdated removal returns to the refreshed member list", async ({
  db,
  slug,
  isolatedUser,
  adminPage: page,
}) => {
  const groupId = crypto.randomUUID();
  await db.insert(userGroup).values({ id: groupId, slug, displayName: "Outdated" });
  await db.insert(groupAssignment).values({ id: crypto.randomUUID(), groupId, userId: isolatedUser.id });
  await page.goto("/en/admin/groups");
  await waitForHydration(page);
  await page.getByRole("row").filter({ hasText: slug }).getByRole("button", { name: "Group members" }).click();
  const dialog = page.getByRole("alertdialog");
  await dialog.getByRole("checkbox", { name: /Test User/ }).check();
  await dialog.getByRole("button", { name: "Preview", exact: true }).click();
  const previewDialog = page.getByRole("alertdialog", { name: "Preview changes" });
  await expect(previewDialog).toBeVisible();

  // Another admin removes the same member first
  await db.delete(groupAssignment).where(eq(groupAssignment.groupId, groupId));
  await previewDialog.getByRole("button", { name: "Apply changes (1)" }).click();

  await expect(previewDialog).toBeHidden();
  await expect(dialog.getByRole("alert")).toContainText("Could not save this selection");
  await expect(dialog.getByRole("tab", { name: "Remove members (0)" })).toBeVisible();
});

test("an archived group keeps its slug", async ({ db, slug, adminPage: page }) => {
  await db.insert(userGroup).values({ id: crypto.randomUUID(), slug, displayName: "Reserved", archivedAt: new Date() });
  await page.goto("/en/admin/groups");
  await waitForHydration(page);
  await expect(page.getByRole("heading", { name: "Groups", level: 1 })).toBeVisible();
  await expect(page.getByRole("row").filter({ hasText: slug })).toBeHidden();
  await page.getByRole("button", { name: /Archived/ }).click();
  await expect(page.getByRole("row").filter({ hasText: slug })).toBeVisible();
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
  await page.goto("/en/admin/groups");
  await waitForHydration(page);
  const dialog = page.getByRole("alertdialog");
  const previewDialog = page.getByRole("alertdialog", { name: "Preview changes" });
  await page.getByRole("row").filter({ hasText: slug }).getByRole("button", { name: "Group members" }).click();
  await expect(dialog.getByText(isolatedUser.email)).toBeVisible();
  await dialog.getByRole("checkbox", { name: new RegExp(isolatedUser.email) }).check();
  await dialog.getByRole("button", { name: "Preview", exact: true }).click();
  await expect(previewDialog.getByRole("button", { name: "Apply changes (1)" })).toBeEnabled();
  const assignment = () => db.query.groupAssignment.findFirst({ where: { id } });
  expect(await assignment()).toMatchObject({ userId: isolatedUser.id, groupId: id });
  await previewDialog.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(previewDialog).toBeHidden();
  await expect(dialog.getByRole("tab", { name: "Remove members (1)" })).toBeVisible();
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
  await page.goto("/en/admin/groups");
  await waitForHydration(page);
  const open = page.getByRole("row").filter({ hasText: pair.parent }).getByRole("button", { name: "Group members" });
  await open.click();
  const dialog = page.getByRole("alertdialog");
  await expect(dialog).toContainText("Via Board");
  await expect(dialog.getByRole("checkbox")).toHaveCount(0);
  await dialog.getByRole("tab", { name: /Add members/ }).click();
  await dialog.getByLabel(/Paste email/).fill(isolatedUser.email);
  await dialog.getByRole("button", { name: "Preview", exact: true }).click();
  const preview = page.getByRole("alertdialog", { name: "Preview changes" });
  const submit = preview.getByRole("button", { name: /Apply changes/ });
  await expect(submit).toBeDisabled();
  await preview.getByRole("checkbox", { name: /directly/ }).check();
  await submit.click();
  await expect(dialog).toHaveCount(0);
  await open.click();
  await expect(dialog).toContainText("Direct and via Board");
  await dialog.getByRole("checkbox", { name: /Test User/ }).check();
  await dialog.getByRole("button", { name: "Preview", exact: true }).click();
  await expect(preview).toContainText("Membership will continue through Board");
  await submit.click();
  await expect(dialog).toHaveCount(0);
  await open.click();
  await expect(dialog).toContainText("Via Board");
  await expect(dialog.getByRole("checkbox")).toHaveCount(0);
});

test("the seeded board is included in Hallinto without duplicate assignments", async ({
  adminPage: page,
  adminUser,
}) => {
  await page.goto("/en/admin/groups");
  await waitForHydration(page);
  const staff = page.getByRole("row").filter({ hasText: "Hallinto" });
  await expect(staff.getByRole("cell", { name: "40", exact: true })).toBeVisible();
  await staff.getByRole("button", { name: "Group members" }).click();
  const dialog = page.getByRole("alertdialog");
  await dialog.getByRole("searchbox").fill(adminUser.email);
  await expect(dialog).toContainText("Via Hallitus");
  await expect(dialog.getByRole("checkbox")).toHaveCount(0);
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
  await page.goto("/en/admin/groups");
  await waitForHydration(page);
  await page.getByRole("row").filter({ hasText: pair.parent }).getByRole("button", { name: "Group members" }).click();
  const members = page.getByRole("alertdialog", { name: /^Staff/ });
  await members.getByRole("button", { name: "Include group" }).click();
  const dialog = page.getByRole("alertdialog", { name: /Include a group/ });
  await dialog.getByRole("searchbox").fill(slug);
  await expect(dialog.getByRole("radio")).toHaveCount(1);
  await dialog.getByRole("radio").check();
  await dialog.getByRole("button", { name: "Include group" }).click();
  await expect(members).toContainText("Via Board");
  await readonlyAdminPage.goto(page.url());
  await waitForHydration(readonlyAdminPage);
  await readonlyAdminPage
    .getByRole("row")
    .filter({ hasText: pair.parent })
    .getByRole("button", { name: "Group members" })
    .click();
  await expect(readonlyAdminPage.getByRole("heading", { name: "Included groups (1)" })).toBeVisible();
  await expect(readonlyAdminPage.getByRole("button", { name: /Include group|Unlink/ })).toHaveCount(0);
  await members.getByRole("button", { name: /Board/ }).click();
  const board = page.getByRole("alertdialog", { name: /^Board/ });
  await expect(board).toContainText(isolatedUser.email);
  await board.getByRole("button", { name: "Include group" }).click();
  await dialog.getByRole("searchbox").fill(slug);
  await expect(dialog.getByText("No available groups found.")).toBeVisible();
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await board.getByRole("button", { name: /Staff/ }).click();
  await members.getByRole("button", { name: "Unlink" }).click();
  const unlink = page.getByRole("alertdialog", { name: /^Unlink/ });
  await expect(unlink.getByRole("heading")).toContainText(`(${pair.child})`);
  await unlink.getByRole("button", { name: "Unlink" }).click();
  await expect(members.getByText("No one is in this group yet.")).toBeVisible();
  expect(
    await db.query.groupAssignment.findFirst({ where: { groupId: pair.child, userId: isolatedUser.id } }),
  ).toBeDefined();
});
