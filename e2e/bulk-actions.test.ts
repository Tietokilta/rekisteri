import assert from "node:assert";
import { test, expect } from "./fixtures/auth";
import postgres from "postgres";
import { drizzle } from "drizzle-orm/postgres-js";
import * as table from "#lib/server/db/schema.js";
import { relations } from "#lib/server/db/relations.js";
import { eq } from "drizzle-orm";
import { generateUserId } from "../src/lib/server/auth/utils";

test.describe("Admin Bulk Actions", () => {
  let db: ReturnType<typeof drizzle>;
  let client: ReturnType<typeof postgres>;

  test.beforeAll(async () => {
    const dbUrl = process.env.DATABASE_URL_TEST;
    assert(dbUrl, "DATABASE_URL_TEST not set");
    client = postgres(dbUrl);
    db = drizzle({ client, relations });
  });

  test.afterAll(async () => {
    await client.end();
  });

  // Which actions the toolbar offers for each status is tested in tests/unit/member-bulk-actions.test.ts,
  // and what bulk approve changes on the server in tests/integration/member-admin-actions.test.ts.
  test("selecting rows shows the toolbar and clearing hides it", async ({ adminPage }) => {
    await adminPage.goto("/fi/admin/members");
    await expect(adminPage.getByRole("heading", { name: "Jäsenrekisteri" })).toBeVisible();
    const toolbar = adminPage.getByTestId("bulk-action-toolbar");
    await expect(adminPage.getByTestId("row-select-checkbox").first()).toBeVisible();
    await expect(toolbar).toBeHidden();

    await adminPage.getByTestId("row-select-checkbox").first().click();
    await expect(toolbar).toContainText("1 valittu");

    await adminPage.getByRole("button", { name: "Tyhjennä valinta" }).click();
    await expect(toolbar).toBeHidden();

    await adminPage.getByTestId("select-all-checkbox").click();
    await expect(toolbar).toBeVisible();
  });

  test.describe("Bulk Approve Members", () => {
    let testUsers: Array<{ id: string; email: string }>;
    let membershipId: string;
    let memberIds: string[];

    test.beforeAll(async () => {
      const uniqueId = crypto.randomUUID();

      // Create test users
      testUsers = [
        { id: generateUserId(), email: `bulk-approve-1-${uniqueId}@example.com` },
        { id: generateUserId(), email: `bulk-approve-2-${uniqueId}@example.com` },
        { id: generateUserId(), email: `bulk-approve-3-${uniqueId}@example.com` },
      ];

      await db.insert(table.user).values(
        testUsers.map((u) => ({
          id: u.id,
          email: u.email,
          firstNames: "Bulk Test",
          lastName: "User",
          homeMunicipality: "Helsinki",
          adminRole: "none" as const,
        })),
      );

      // Get a membership
      const [membership] = await db
        .select()
        .from(table.membership)
        .where(eq(table.membership.membershipTypeId, "varsinainen-jasen"))
        .limit(1);
      assert(membership, "Membership not found");
      membershipId = membership.id;

      // Create members with awaiting_approval status
      memberIds = testUsers.map(() => generateUserId());
      await db.insert(table.member).values(
        testUsers.map((u, i) => {
          const id = memberIds[i];
          assert(id, "Member ID not found");
          return {
            id,
            userId: u.id,
            membershipId: membershipId,
            status: "awaiting_approval" as const,
          };
        }),
      );
    });

    test.afterAll(async () => {
      // Clean up
      for (const id of memberIds) {
        await db.delete(table.member).where(eq(table.member.id, id));
      }
      for (const u of testUsers) {
        await db.delete(table.user).where(eq(table.user.id, u.id));
      }
    });

    test("bulk approve action approves all selected members", async ({ adminPage }) => {
      await adminPage.goto("/fi/admin/members");

      // Wait for page to load
      await expect(adminPage.getByRole("heading", { name: "Jäsenrekisteri" })).toBeVisible();

      // Filter by awaiting approval status
      await adminPage.getByTestId("status-filter").click();
      await adminPage.getByRole("option", { name: "Odottaa hyväksyntää" }).click();

      // Search for our test users
      await adminPage.getByPlaceholder("Hae jäseniä").fill("bulk-approve");

      // Wait for filtered results - all 3 should be visible
      const firstTestUser = testUsers[0];
      const secondTestUser = testUsers[1];
      const thirdTestUser = testUsers[2];
      assert(firstTestUser, "Test user not found");
      assert(secondTestUser, "Test user not found");
      assert(thirdTestUser, "Test user not found");
      await expect(adminPage.getByText(firstTestUser.email)).toBeVisible();
      await expect(adminPage.getByText(secondTestUser.email)).toBeVisible();
      await expect(adminPage.getByText(thirdTestUser.email)).toBeVisible();

      // Select all filtered rows
      const selectAllCheckbox = adminPage.getByTestId("select-all-checkbox");
      await selectAllCheckbox.click();

      // Toolbar should appear with approve button
      const toolbar = adminPage.getByTestId("bulk-action-toolbar");
      await expect(toolbar).toBeVisible();
      await expect(adminPage.getByTestId("bulk-approve-button")).toBeVisible();

      // Click bulk approve
      await adminPage.getByTestId("bulk-approve-button").click();

      // Confirm the dialog
      await adminPage.getByRole("button", { name: "Vahvista" }).click();

      // Wait for toolbar to disappear (indicates action completed)
      await expect(adminPage.getByTestId("bulk-action-toolbar")).toBeHidden();

      // Verify via UI: members should no longer appear in "awaiting approval" filter
      // (they are now active, so they won't match the current filter)
      await expect(adminPage.getByText(firstTestUser.email)).toBeHidden();
      await expect(adminPage.getByText(secondTestUser.email)).toBeHidden();
      await expect(adminPage.getByText(thirdTestUser.email)).toBeHidden();

      // Additionally verify they appear in the "active" filter
      await adminPage.getByTestId("status-filter").click();
      await adminPage.getByRole("option", { name: "Aktiivinen" }).click();
      await adminPage.getByPlaceholder("Hae jäseniä").fill("bulk-approve");
      await expect(adminPage.getByText(firstTestUser.email)).toBeVisible();
      await expect(adminPage.getByText(secondTestUser.email)).toBeVisible();
      await expect(adminPage.getByText(thirdTestUser.email)).toBeVisible();
    });
  });
});
