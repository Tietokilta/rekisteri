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
    await expect(suggestion.locator('[data-account="secondary"] [data-signal="blocks-renewal"]')).toHaveText(
      "Ei uusinut",
    );
    await expect(suggestion.locator('[data-highlight="same-name"]').first()).toBeVisible();
    await suggestion.getByRole("button", { name: "Jäsenyydet" }).click();
    await expect(suggestion.getByTestId("membership-year-strip")).toBeVisible();

    await suggestion.getByRole("button", { name: "Avaa yhdistäminen" }).click();

    // The account with this period's membership is kept as target
    const wizard = adminPage.getByTestId("merge-wizard");
    await expect(wizard.getByText(pair.paid.email).first()).toBeVisible();
    await expect(wizard.getByText(pair.unpaid.email).first()).toBeVisible();

    // Both confirmation inputs are shown directly in the same view with each account's email as placeholder
    await expect(wizard.getByTestId("merge-target-email-input")).toHaveAttribute("placeholder", pair.paid.email);
    await expect(wizard.getByTestId("merge-source-email-input")).toHaveAttribute("placeholder", pair.unpaid.email);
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
    await expect(match.locator('[data-signal="blocks-renewal"]')).toHaveText("Kohde ei uusinut");
    await match.click();

    // Picking a likely match selects it as the source while keeping the chosen target account
    await expect(wizard.getByTestId("merge-target-email-input")).toHaveAttribute("placeholder", pair.unpaid.email);
    await expect(wizard.getByTestId("merge-source-email-input")).toHaveAttribute("placeholder", pair.paid.email);

    // Swapping moves the paid account into target and the unpaid account into source
    await wizard.getByTestId("merge-swap-accounts").click();
    await expect(wizard.getByTestId("merge-target-email-input")).toHaveAttribute("placeholder", pair.paid.email);
    await expect(wizard.getByTestId("merge-source-email-input")).toHaveAttribute("placeholder", pair.unpaid.email);
  });

  // The suggestions are fetched again after dismissing, so this also shows the dismissal was saved.
  // Storing it in canonical order and hiding dismissed pairs are tested in
  // tests/integration/merge-suggestions.test.ts.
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
