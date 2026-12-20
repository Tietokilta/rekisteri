import assert from "node:assert";
import { and, eq, inArray, lt } from "drizzle-orm";
import * as table from "#lib/server/db/schema.js";
import { test as dbTest, expect } from "./fixtures/db";
import { waitForHydration } from "./helpers/hydration";

type SeededMembership = {
  id: string;
  startTime: Date;
  endTime: Date;
};

type SeedFactory = {
  membership: SeededMembership;
  createPerson: (opts: { email: string; firstNames: string; lastName: string }) => Promise<{
    userId: string;
    memberId: string;
  }>;
  createOrg: (organizationName: string) => Promise<{ memberId: string }>;
};

const test = dbTest.extend<{ seed: SeedFactory }>({
  seed: async ({ db }, use) => {
    const [membership] = await db
      .select({
        id: table.membership.id,
        startTime: table.membership.startTime,
        endTime: table.membership.endTime,
      })
      .from(table.membership)
      .where(and(eq(table.membership.membershipTypeId, "varsinainen-jasen"), lt(table.membership.endTime, new Date())))
      .limit(1);
    assert(membership, "Ended seeded membership not found");

    const memberIds: string[] = [];
    const userIds: string[] = [];

    try {
      await use({
        membership,
        async createPerson({ email, firstNames, lastName }) {
          const userId = crypto.randomUUID();
          const memberId = crypto.randomUUID();
          userIds.push(userId);
          memberIds.push(memberId);

          await db.insert(table.user).values({
            id: userId,
            email,
            firstNames,
            lastName,
            homeMunicipality: "Espoo",
            preferredLanguage: "finnish",
          });
          await db.insert(table.member).values({
            id: memberId,
            userId,
            membershipId: membership.id,
            status: "active",
          });

          return { userId, memberId };
        },
        async createOrg(organizationName) {
          const memberId = crypto.randomUUID();
          memberIds.push(memberId);

          await db.insert(table.member).values({
            id: memberId,
            userId: null,
            organizationName,
            membershipId: membership.id,
            status: "active",
          });

          return { memberId };
        },
      });
    } finally {
      if (memberIds.length > 0) {
        await db.delete(table.member).where(inArray(table.member.id, memberIds));
      }
      if (userIds.length > 0) {
        await db.delete(table.user).where(inArray(table.user.id, userIds));
      }
    }
  },
});

// Delivery rules, audit writes, rollback, and SMTP error classification live in
// tests/unit/deemed-resigned-notice.test.ts and tests/integration/deemed-resigned-notice.test.ts.
test.describe("Deemed-resigned email notices", () => {
  test("bulk deem-resigned shows unsent notices dialog for an organization without email and copies follow-up list", async ({
    adminPage,
    seed,
  }) => {
    const tag = `deem-notice-${crypto.randomUUID().slice(0, 8)}`;
    const personEmail = `${tag}@example.com`;
    const orgName = `Yhdistys ${tag} ry`;
    const periodFormatter = new Intl.DateTimeFormat("fi-FI", { dateStyle: "long", timeZone: "UTC" });
    const expectedPeriod = `${periodFormatter.format(seed.membership.startTime)} – ${periodFormatter.format(seed.membership.endTime)}`;

    await seed.createPerson({ email: personEmail, firstNames: "Ilmoitus", lastName: tag });
    await seed.createOrg(orgName);

    await adminPage.goto("/fi/admin/members");
    await waitForHydration(adminPage);
    await expect(adminPage.getByRole("heading", { name: "Jäsenrekisteri" })).toBeVisible();

    await adminPage.getByRole("button", { name: "Aktiivinen" }).click();
    await adminPage.getByPlaceholder("Hae jäseniä").fill(tag);
    await expect(adminPage.getByText(personEmail)).toBeVisible();
    await expect(adminPage.getByText(orgName)).toBeVisible();

    await adminPage.getByTestId("select-all-checkbox").click();
    await adminPage.getByTestId("bulk-deem-resigned-button").click();
    await adminPage.getByRole("button", { name: "Vahvista" }).click();

    await expect(adminPage.getByTestId("deemed-resigned-failures-title")).toBeVisible();
    const failureItems = adminPage.getByTestId("deemed-resigned-failure-item");
    await expect(failureItems).toHaveCount(1);
    await expect(failureItems.first()).toContainText(orgName);
    await expect(failureItems.first()).toContainText(`Varsinainen jäsen (${expectedPeriod})`);
    await expect(failureItems.first()).toContainText("Ei sähköpostiosoitetta");

    await adminPage.context().grantPermissions(["clipboard-read", "clipboard-write"]);
    await adminPage.getByTestId("deemed-resigned-failures-copy").click();
    const clipboardText = await adminPage.evaluate(() => navigator.clipboard.readText());
    expect(clipboardText).toBe(`${orgName} — Varsinainen jäsen (${expectedPeriod}) — Ei sähköpostiosoitetta`);

    await adminPage.getByTestId("deemed-resigned-failures-close").click();
    await expect(adminPage.getByTestId("deemed-resigned-failures-title")).toBeHidden();

    // Both members have moved out of the active filter
    await expect(adminPage.getByText(personEmail)).toBeHidden();
    await expect(adminPage.getByText(orgName)).toBeHidden();
  });

  test("single deem-resigned shows sent toast and removes member from active list", async ({ adminPage, seed }) => {
    const tag = `deem-single-${crypto.randomUUID().slice(0, 8)}`;
    const personEmail = `${tag}@example.com`;
    await seed.createPerson({ email: personEmail, firstNames: "Yksittäinen", lastName: tag });

    await adminPage.goto("/fi/admin/members");
    await waitForHydration(adminPage);
    await expect(adminPage.getByRole("heading", { name: "Jäsenrekisteri" })).toBeVisible();

    await adminPage.getByRole("button", { name: "Aktiivinen" }).click();
    await adminPage.getByPlaceholder("Hae jäseniä").fill(tag);
    const memberCell = adminPage.getByRole("cell", { name: personEmail, exact: true });
    await expect(memberCell).toBeVisible();

    await adminPage.getByRole("row", { name: tag }).getByRole("button").first().click();
    await adminPage.getByRole("button", { name: /Katso eronneeksi/ }).click();
    await adminPage.getByRole("button", { name: "Vahvista" }).click();

    await expect(adminPage.getByText("1 jäsen katsottu eronneeksi. Ilmoitus lähetetty (1).")).toBeVisible();
    await expect(adminPage.getByTestId("deemed-resigned-failures-title")).toBeHidden();
    await expect(memberCell).toBeHidden();
  });
});
