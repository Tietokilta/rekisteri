import assert from "node:assert";
import { test, expect } from "./fixtures/auth";
import postgres from "postgres";
import { drizzle } from "drizzle-orm/postgres-js";
import * as table from "#lib/server/db/schema.js";
import { relations } from "#lib/server/db/relations.js";
import { eq, and, inArray } from "drizzle-orm";
import { generateUserId } from "../src/lib/server/auth/utils";
import { formatAcademicYear } from "#lib/shared/membership-years.js";

test.describe("User Merge Feature", () => {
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

  test.describe("Negative Cases - Validation", () => {
    let primaryUser: { id: string; email: string };
    let secondaryUser: { id: string; email: string };
    let membershipId: string;

    test.beforeAll(async () => {
      // Create test users with unique emails
      const uniqueId = crypto.randomUUID();
      primaryUser = {
        id: generateUserId(),
        email: `merge-primary-${uniqueId}@example.com`,
      };

      secondaryUser = {
        id: generateUserId(),
        email: `merge-secondary-${uniqueId}@example.com`,
      };

      await db.insert(table.user).values([
        {
          id: primaryUser.id,
          email: primaryUser.email,
          firstNames: "Primary",
          lastName: "User",
          adminRole: "none",
        },
        {
          id: secondaryUser.id,
          email: secondaryUser.email,
          firstNames: "Secondary",
          lastName: "User",
          adminRole: "none",
        },
      ]);

      // Get an existing membership for overlapping test
      const [membership] = await db
        .select()
        .from(table.membership)
        .where(eq(table.membership.membershipTypeId, "varsinainen-jasen"))
        .limit(1);
      assert(membership, "Membership not found");
      membershipId = membership.id;
    });

    test.afterAll(async () => {
      // Clean up test data
      await db.delete(table.member).where(eq(table.member.userId, primaryUser.id));
      await db.delete(table.member).where(eq(table.member.userId, secondaryUser.id));
      await db.delete(table.user).where(eq(table.user.id, primaryUser.id));
      await db.delete(table.user).where(eq(table.user.id, secondaryUser.id));
    });

    test("cannot merge when overlapping memberships exist", async ({ adminPage }) => {
      // The dialog blocks a conflict it can see, so the second membership is added only after
      // reaching the last step: the server must still refuse the merge.
      await db.insert(table.member).values({
        id: generateUserId(),
        userId: primaryUser.id,
        membershipId: membershipId,
        status: "active",
      });

      await adminPage.goto("/fi/admin/users");

      // Wait for page to load
      await expect(adminPage.getByRole("heading", { name: "Käyttäjät" })).toBeVisible();

      // Search for primary user
      const searchInput = adminPage.getByPlaceholder("Hae käyttäjiä");
      await searchInput.fill(primaryUser.email);

      // Wait for the user to appear in a table row
      await expect(adminPage.getByTestId("user-row").filter({ hasText: primaryUser.email })).toBeVisible();

      // Click merge button for primary user
      await adminPage
        .getByRole("row")
        .filter({ hasText: primaryUser.email })
        .getByRole("button", { name: "Yhdistä käyttäjät" })
        .click();

      // Wait for merge wizard to open
      const mergeWizard = adminPage.getByTestId("merge-wizard");
      const secondarySearchInput = mergeWizard.getByPlaceholder("Hae lähdetiliä sähköpostilla tai nimellä...");
      await expect(secondarySearchInput).toBeVisible();

      // Search for source user within wizard
      await secondarySearchInput.fill(secondaryUser.email);

      // Wait for and click on source user to select
      const secondaryUserButton = mergeWizard.getByRole("button", { name: secondaryUser.email });
      await expect(secondaryUserButton).toBeVisible();
      await secondaryUserButton.click();

      // Fill in email confirmations (source first, target second)
      const emailInputs = mergeWizard.locator('input[type="email"]');
      await emailInputs.first().fill(secondaryUser.email);
      await emailInputs.last().fill(primaryUser.email);

      await db.insert(table.member).values({
        id: generateUserId(),
        userId: secondaryUser.id,
        membershipId: membershipId,
        status: "active",
      });

      // Click merge button using testid
      await adminPage.getByTestId("merge-submit-button").click();

      // Merge should fail due to overlapping memberships
      // Wait for error toast to appear (indicates merge failed)
      await expect(adminPage.locator('[data-sonner-toast][data-type="error"]')).toBeVisible();

      // Verify wizard is still visible (didn't close on success)
      await expect(mergeWizard).toBeVisible();

      // Verify secondary user was NOT deleted (merge failed)
      const [userStillExists] = await db.select().from(table.user).where(eq(table.user.id, secondaryUser.id)).limit(1);
      expect(userStillExists).toBeDefined();

      // Clean up the memberships for next tests
      await db
        .delete(table.member)
        .where(and(eq(table.member.userId, primaryUser.id), eq(table.member.membershipId, membershipId)));
      await db
        .delete(table.member)
        .where(and(eq(table.member.userId, secondaryUser.id), eq(table.member.membershipId, membershipId)));
    });
  });

  // What a merge moves (members, secondary emails, meeting attendance, the audit row) is tested in
  // tests/integration/user-merge.test.ts; this checks the wizard from start to finish.
  test.describe("Successful merge", () => {
    let primaryUser: { id: string; email: string };
    let secondaryUser: { id: string; email: string };
    let sharedMeetingId: string;
    let ownMeetingId: string;

    test.beforeEach(async () => {
      const uniqueId = crypto.randomUUID();
      primaryUser = { id: generateUserId(), email: `merge-success-primary-${uniqueId}@example.com` };
      secondaryUser = { id: generateUserId(), email: `merge-success-secondary-${uniqueId}@example.com` };
      sharedMeetingId = crypto.randomUUID();
      ownMeetingId = crypto.randomUUID();
      await db.insert(table.user).values([
        { id: primaryUser.id, email: primaryUser.email, firstNames: "Success", lastName: "Primary", adminRole: "none" },
        {
          id: secondaryUser.id,
          email: secondaryUser.email,
          firstNames: "Success",
          lastName: "Secondary",
          adminRole: "none",
        },
      ]);
      // Both accounts attended one meeting, so the wizard warns about it
      await db.insert(table.meeting).values([
        { id: sharedMeetingId, title: `Shared meeting ${uniqueId.slice(0, 8)}` },
        { id: ownMeetingId, title: `Own meeting ${uniqueId.slice(0, 8)}` },
      ]);
      await db.insert(table.meetingAttendee).values([
        { id: crypto.randomUUID(), meetingId: sharedMeetingId, userId: primaryUser.id, displayName: "Primary" },
        { id: crypto.randomUUID(), meetingId: sharedMeetingId, userId: secondaryUser.id, displayName: "Secondary" },
        { id: crypto.randomUUID(), meetingId: ownMeetingId, userId: secondaryUser.id, displayName: "Secondary" },
      ]);
    });

    test.afterEach(async () => {
      const meetingIds = [sharedMeetingId, ownMeetingId];
      await db.delete(table.meetingAttendee).where(inArray(table.meetingAttendee.meetingId, meetingIds));
      await db.delete(table.meeting).where(inArray(table.meeting.id, meetingIds));
      await db.delete(table.secondaryEmail).where(eq(table.secondaryEmail.userId, primaryUser.id));
      await db.delete(table.user).where(inArray(table.user.id, [primaryUser.id, secondaryUser.id]));
    });

    test("merges two accounts after both emails are typed in", async ({ adminPage }) => {
      await adminPage.goto("/fi/admin/users");
      await adminPage.getByPlaceholder("Hae käyttäjiä").fill(primaryUser.email);
      await adminPage
        .getByRole("row")
        .filter({ hasText: primaryUser.email })
        .getByRole("button", { name: "Yhdistä käyttäjät" })
        .click();

      const mergeWizard = adminPage.getByTestId("merge-wizard");
      await mergeWizard.getByPlaceholder("Hae lähdetiliä sähköpostilla tai nimellä...").fill(secondaryUser.email);
      await mergeWizard.getByRole("button", { name: secondaryUser.email }).click();

      await expect(mergeWizard.getByTestId("merge-shared-meetings")).toContainText("Shared meeting");
      await expect(mergeWizard.getByTestId("merge-shared-meetings")).not.toContainText("Own meeting");

      // The merge stays disabled until both emails match, ignoring case (source first, target second)
      const emailInputs = mergeWizard.locator('input[type="email"]');
      const mergeButton = adminPage.getByTestId("merge-submit-button");
      await emailInputs.first().fill(secondaryUser.email.toUpperCase());
      await emailInputs.last().fill("wrong@example.com");
      await expect(mergeButton).toBeDisabled();
      await emailInputs.last().fill(primaryUser.email);
      await expect(mergeButton).toBeEnabled();
      await mergeButton.click();

      await expect(mergeWizard).toBeHidden();
      await expect(adminPage.locator('[data-sonner-toast][data-type="success"]')).toBeVisible();

      // Only the primary account is left
      await adminPage.getByPlaceholder("Hae käyttäjiä").fill(primaryUser.email);
      await expect(adminPage.getByTestId("user-row").filter({ hasText: primaryUser.email })).toBeVisible();
      await adminPage.getByPlaceholder("Hae käyttäjiä").fill(secondaryUser.email);
      await expect(adminPage.getByTestId("user-row")).toHaveCount(0);
    });

    test("warns when the source's admin role would be lost, until the accounts are swapped", async ({ adminPage }) => {
      await db.update(table.user).set({ adminRole: "admin" }).where(eq(table.user.id, secondaryUser.id));
      await adminPage.goto("/fi/admin/users");
      await adminPage.getByPlaceholder("Hae käyttäjiä").fill(primaryUser.email);
      await adminPage
        .getByRole("row")
        .filter({ hasText: primaryUser.email })
        .getByRole("button", { name: "Yhdistä käyttäjät" })
        .click();

      const mergeWizard = adminPage.getByTestId("merge-wizard");
      await mergeWizard.getByPlaceholder("Hae lähdetiliä sähköpostilla tai nimellä...").fill(secondaryUser.email);
      await mergeWizard.getByRole("button", { name: secondaryUser.email }).click();
      await expect(mergeWizard.getByTestId("merge-loses-role")).toBeVisible();

      await mergeWizard.getByRole("button", { name: "Vaihda lähde- ja kohdetili keskenään" }).click();
      await expect(mergeWizard.getByTestId("merge-submit-button")).toBeVisible();
      await expect(mergeWizard.getByTestId("merge-loses-role")).toBeHidden();
    });

    test("wizard steps back, closes and reopens at the first step", async ({ adminPage }) => {
      await adminPage.goto("/fi/admin/users");
      await adminPage.getByPlaceholder("Hae käyttäjiä").fill(primaryUser.email);
      const mergeButton = adminPage
        .getByRole("row")
        .filter({ hasText: primaryUser.email })
        .getByRole("button", { name: "Yhdistä käyttäjät" });
      await mergeButton.click();

      const mergeWizard = adminPage.getByTestId("merge-wizard");
      const searchInput = mergeWizard.getByPlaceholder("Hae lähdetiliä sähköpostilla tai nimellä...");
      await searchInput.fill(secondaryUser.email);
      await mergeWizard.getByRole("button", { name: secondaryUser.email }).click();
      await expect(adminPage.getByTestId("merge-submit-button")).toBeVisible();

      await mergeWizard.getByTestId("merge-clear-source").click();
      await expect(searchInput).toBeVisible();

      await adminPage.getByTestId("merge-wizard-close").click();
      await expect(mergeWizard).toBeHidden();

      await mergeButton.click();
      await expect(searchInput).toBeVisible();
    });
  });

  test.describe("Membership year strip", () => {
    let primaryUser: { id: string; email: string };
    let secondaryUser: { id: string; email: string };
    let years: number[];
    let membershipIds: string[];

    test.beforeEach(async () => {
      const uniqueId = crypto.randomUUID();
      primaryUser = { id: generateUserId(), email: `strip-primary-${uniqueId}@example.com` };
      secondaryUser = { id: generateUserId(), email: `strip-secondary-${uniqueId}@example.com` };
      await db.insert(table.user).values([
        { id: primaryUser.id, email: primaryUser.email, firstNames: "Strip", lastName: "Primary", adminRole: "none" },
        {
          id: secondaryUser.id,
          email: secondaryUser.email,
          firstNames: "Strip",
          lastName: "Secondary",
          adminRole: "none",
        },
      ]);
      // Own memberships in the 1900s, so other workers' data can't shift the years. A random
      // minute keeps (type, start time) unique across parallel runs.
      const firstYear = 1900 + Math.floor(Math.random() * 90);
      const minute = Math.floor(Math.random() * 60);
      years = [firstYear, firstYear + 1, firstYear + 2];
      const memberships = years.map((year) => ({
        id: crypto.randomUUID(),
        membershipTypeId: "varsinainen-jasen",
        startTime: new Date(Date.UTC(year, 7, 1, 6, minute)),
        endTime: new Date(Date.UTC(year + 1, 6, 31, 6, minute)),
      }));
      await db.insert(table.membership).values(memberships);
      membershipIds = memberships.map((m) => m.id);
      const [first, second, third] = memberships;
      if (!first || !second || !third) throw new Error("unreachable");
      await db.insert(table.member).values([
        { id: crypto.randomUUID(), userId: primaryUser.id, membershipId: first.id, status: "active" },
        // Both accounts paid for the same year: the merge is rejected
        { id: crypto.randomUUID(), userId: primaryUser.id, membershipId: second.id, status: "active" },
        { id: crypto.randomUUID(), userId: secondaryUser.id, membershipId: second.id, status: "active" },
        // Resigned doesn't block, even though primary holds nothing that year
        { id: crypto.randomUUID(), userId: secondaryUser.id, membershipId: third.id, status: "resigned" },
      ]);
    });

    test.afterEach(async () => {
      await db.delete(table.member).where(inArray(table.member.userId, [primaryUser.id, secondaryUser.id]));
      await db.delete(table.user).where(inArray(table.user.id, [primaryUser.id, secondaryUser.id]));
      await db.delete(table.membership).where(inArray(table.membership.id, membershipIds));
    });

    test("shows both accounts by year and highlights the blocking membership", async ({ adminPage }) => {
      await adminPage.goto("/fi/admin/users");
      await adminPage.getByPlaceholder("Hae käyttäjiä").fill(primaryUser.email);
      await adminPage
        .getByRole("row")
        .filter({ hasText: primaryUser.email })
        .getByRole("button", { name: "Yhdistä käyttäjät" })
        .click();
      const mergeWizard = adminPage.getByTestId("merge-wizard");
      await mergeWizard.getByPlaceholder("Hae lähdetiliä sähköpostilla tai nimellä...").fill(secondaryUser.email);
      await mergeWizard.getByRole("button", { name: secondaryUser.email }).click();

      const strip = mergeWizard.getByTestId("membership-year-strip");
      const [firstYear, secondYear, thirdYear] = years as [number, number, number];
      const cell = (column: string, year: number) =>
        strip.locator(`tr[data-year="${year}"] td[data-column="${column}"]`);

      await expect(strip.getByRole("rowheader", { name: formatAcademicYear(firstYear) })).toBeVisible();
      await expect(strip.getByRole("columnheader", { name: "Lähde", exact: true })).toBeVisible();
      await expect(strip.getByRole("columnheader", { name: "Kohde", exact: true })).toBeVisible();
      await expect(strip.getByRole("columnheader", { name: "Tulos", exact: true })).toBeVisible();
      await expect(strip.getByRole("columnheader", { name: new RegExp(secondaryUser.email) })).toBeVisible();
      await expect(strip.getByRole("columnheader", { name: new RegExp(primaryUser.email) }).first()).toBeVisible();

      await expect(cell("primary", firstYear).locator("li")).toHaveAttribute("data-status", "active");
      await expect(cell("secondary", firstYear).locator("li")).toHaveCount(0);
      await expect(cell("secondary", secondYear).locator("li")).toHaveAttribute("data-status", "active");

      // The merged row holds everything; only the duplicated blocking membership is highlighted
      await expect(cell("merged", firstYear).locator("li")).toHaveCount(1);
      await expect(cell("merged", secondYear).locator("li[data-conflict]")).toHaveCount(2);
      await expect(cell("merged", secondYear)).toHaveAttribute("data-conflict", "true");
      await expect(cell("merged", thirdYear).locator("li")).toHaveAttribute("data-status", "resigned");
      await expect(cell("merged", thirdYear)).not.toHaveAttribute("data-conflict");
      await expect(cell("primary", secondYear)).not.toHaveAttribute("data-conflict");

      await expect(mergeWizard.getByTestId("merge-membership-conflicts")).toContainText(formatAcademicYear(secondYear));
      // Even with both emails typed, a blocking conflict keeps merge disabled
      const emailInputs = mergeWizard.locator('input[type="email"]');
      await emailInputs.first().fill(secondaryUser.email);
      await emailInputs.last().fill(primaryUser.email);
      await expect(adminPage.getByTestId("merge-submit-button")).toBeDisabled();
    });
  });
});
