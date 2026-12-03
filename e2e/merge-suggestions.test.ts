import assert from "node:assert";
import { test, expect } from "./fixtures/auth";
import postgres from "postgres";
import { drizzle } from "drizzle-orm/postgres-js";
import { and, eq, gt, inArray, lte } from "drizzle-orm";
import * as table from "#lib/server/db/schema.js";
import { relations } from "#lib/server/db/relations.js";
import { generateUserId } from "../src/lib/server/auth/utils";

test.describe("Suggested merges", () => {
  let db: ReturnType<typeof drizzle<typeof relations>>;
  let client: ReturnType<typeof postgres>;

  /** One person split into two accounts: the paid one has this period's membership, the other only last year's. */
  let pair: { lastName: string; paid: { id: string; email: string }; unpaid: { id: string; email: string } };

  test.beforeAll(async () => {
    const dbUrl = process.env.DATABASE_URL_TEST;
    assert(dbUrl, "DATABASE_URL_TEST not set");
    client = postgres(dbUrl);
    db = drizzle({ client, relations });
  });

  test.afterAll(async () => {
    await client.end();
  });

  test.beforeEach(async () => {
    const token = crypto.randomUUID().slice(0, 8);
    pair = {
      lastName: `Kaksoistili${token}`,
      paid: { id: generateUserId(), email: `suggest-paid-${token}@example.com` },
      unpaid: { id: generateUserId(), email: `suggest-unpaid-${token}@example.com` },
    };
    const now = new Date();
    const [current] = await db
      .select({ id: table.membership.id })
      .from(table.membership)
      .where(
        and(
          eq(table.membership.membershipTypeId, "varsinainen-jasen"),
          lte(table.membership.startTime, now),
          gt(table.membership.endTime, now),
        ),
      )
      .limit(1);
    const [past] = await db
      .select({ id: table.membership.id })
      .from(table.membership)
      .where(and(eq(table.membership.membershipTypeId, "varsinainen-jasen"), lte(table.membership.endTime, now)))
      .limit(1);
    if (!current || !past) throw new Error("Seeded memberships not found");

    await db.insert(table.user).values([
      { id: pair.paid.id, email: pair.paid.email, firstNames: "Testi Henkilö", lastName: pair.lastName },
      { id: pair.unpaid.id, email: pair.unpaid.email, firstNames: "Testi", lastName: pair.lastName },
    ]);
    await db.insert(table.member).values([
      { id: crypto.randomUUID(), userId: pair.paid.id, membershipId: current.id, status: "active" },
      { id: crypto.randomUUID(), userId: pair.unpaid.id, membershipId: past.id, status: "active" },
    ]);
  });

  test.afterEach(async () => {
    const ids = [pair.paid.id, pair.unpaid.id];
    await db.delete(table.member).where(inArray(table.member.userId, ids));
    // Dismissals go with the users
    await db.delete(table.user).where(inArray(table.user.id, ids));
  });

  test("opens a suggested pair in the merge dialog with both accounts filled in", async ({ adminPage }) => {
    await adminPage.goto("/fi/admin/users");
    await adminPage.getByPlaceholder("Hae käyttäjiä").fill(pair.lastName);

    const suggestion = adminPage.getByTestId("merge-suggestion");
    await expect(suggestion).toHaveCount(1);
    await expect(suggestion.locator('[data-signal="blocks-renewal"]')).toHaveText("Maksettu vain toisella tilillä");
    await expect(suggestion.locator('[data-signal="same-name"]')).toBeVisible();
    await suggestion.getByRole("button", { name: "Jäsenyysvuodet" }).click();
    await expect(suggestion.getByTestId("membership-year-strip")).toBeVisible();

    await suggestion.getByRole("button", { name: "Avaa yhdistäminen" }).click();

    // The account with this period's membership is kept
    const wizard = adminPage.getByTestId("merge-wizard");
    await expect(wizard.getByText("Vaihe 2: Tarkista yhdistettävät tiedot")).toBeVisible();
    await expect(wizard.getByText(pair.paid.email).first()).toBeVisible();
    await expect(wizard.getByText(pair.unpaid.email).first()).toBeVisible();

    // The step where both emails are typed in is still there
    await wizard.getByRole("button", { name: "Seuraava" }).click();
    await expect(wizard.getByText("Vaihe 3: Vahvista yhdistäminen")).toBeVisible();
    await expect(wizard.locator("p.text-primary", { hasText: pair.paid.email })).toBeVisible();
    await expect(wizard.locator("p.text-destructive", { hasText: pair.unpaid.email })).toBeVisible();
  });

  test("offers likely matches in the merge dialog before any search", async ({ adminPage }) => {
    await adminPage.goto("/fi/admin/users");
    await adminPage.getByPlaceholder("Hae käyttäjiä").fill(pair.unpaid.email);

    const row = adminPage.getByTestId("user-row").filter({ hasText: pair.unpaid.email });
    await expect(row.getByTestId("merge-suggestion-badge")).toHaveText("1");
    await row.getByRole("button", { name: "Yhdistä käyttäjät (1 yhdistämisehdotus)" }).click();

    const wizard = adminPage.getByTestId("merge-wizard");
    const match = wizard.getByTestId("merge-likely-match");
    await expect(match).toHaveCount(1);
    await expect(match).toContainText(pair.paid.email);
    await match.click();

    // Opened from the unpaid account, the suggestion still keeps the paid one
    await expect(wizard.getByText("Vaihe 2: Tarkista yhdistettävät tiedot")).toBeVisible();
    await wizard.getByRole("button", { name: "Seuraava" }).click();
    await expect(wizard.locator("p.text-primary", { hasText: pair.paid.email })).toBeVisible();
    await expect(wizard.locator("p.text-destructive", { hasText: pair.unpaid.email })).toBeVisible();
  });

  test("dismissing a pair as different people keeps it hidden", async ({ adminPage, adminUser }) => {
    // A third account with the same name keeps two other pairs listed, so the checks after
    // reloading wait for the suggestions to load instead of passing before they arrive
    const third = { id: generateUserId(), email: `suggest-third-${crypto.randomUUID().slice(0, 8)}@example.com` };
    await db.insert(table.user).values({ ...third, firstNames: "Testi", lastName: pair.lastName });
    try {
      await adminPage.goto("/fi/admin/users");
      await adminPage.getByPlaceholder("Hae käyttäjiä").fill(pair.lastName);

      const suggestions = adminPage.getByTestId("merge-suggestion");
      const dismissed = adminPage.locator(
        `[data-primary-user-id="${pair.paid.id}"][data-secondary-user-id="${pair.unpaid.id}"]`,
      );
      await expect(suggestions).toHaveCount(3);
      await dismissed.getByRole("button", { name: "Eri henkilöt" }).click();
      await expect(suggestions).toHaveCount(2);
      await expect(dismissed).toHaveCount(0);

      const [userAId, userBId] = [pair.paid.id, pair.unpaid.id].toSorted();
      const dismissals = await db
        .select()
        .from(table.userMergeDismissal)
        .where(inArray(table.userMergeDismissal.userAId, [pair.paid.id, pair.unpaid.id, third.id]));
      expect(dismissals).toMatchObject([{ userAId, userBId, dismissedBy: adminUser.id }]);

      await adminPage.reload();
      await adminPage.getByPlaceholder("Hae käyttäjiä").fill(pair.lastName);
      await expect(suggestions).toHaveCount(2);
      await expect(dismissed).toHaveCount(0);
    } finally {
      await db.delete(table.user).where(eq(table.user.id, third.id));
    }
  });

  test("dismissing the only pair removes the badge", async ({ adminPage }) => {
    await adminPage.goto("/fi/admin/users");
    await adminPage.getByPlaceholder("Hae käyttäjiä").fill(pair.lastName);

    const suggestion = adminPage.getByTestId("merge-suggestion");
    await expect(adminPage.getByTestId("merge-suggestion-badge")).toHaveCount(2);
    await suggestion.getByRole("button", { name: "Eri henkilöt" }).click();
    await expect(suggestion).toHaveCount(0);
    await expect(adminPage.getByTestId("merge-suggestion-badge")).toHaveCount(0);
  });

  test("the page doesn't wait for suggestions before rendering", async ({ adminPage }) => {
    // Hold back remote function calls: the user list must render and show suggestions as loading
    let release = () => {};
    const released = new Promise<void>((resolve) => (release = resolve));
    await adminPage.route("**/_app/remote/**", async (route) => {
      await released;
      await route.continue();
    });

    await adminPage.goto("/fi/admin/users");
    await expect(adminPage.getByTestId("user-row").first()).toBeVisible();
    const loading = adminPage.getByTestId("merge-suggestions-loading");
    await expect(loading).toBeVisible();

    release();
    await expect(adminPage.getByTestId("merge-suggestions")).toBeVisible();
    await expect(loading).toHaveCount(0);
  });

  test("read-only admins don't see suggestions", async ({ readonlyAdminPage }) => {
    await readonlyAdminPage.goto("/fi/admin/users");
    await readonlyAdminPage.getByPlaceholder("Hae käyttäjiä").fill(pair.lastName);
    await expect(readonlyAdminPage.getByTestId("user-row").filter({ hasText: pair.unpaid.email })).toBeVisible();
    await expect(readonlyAdminPage.getByTestId("merge-suggestions")).toHaveCount(0);
  });
});
