import assert from "node:assert";
import { test as dbTest, expect } from "./fixtures/db";
import { waitForHydration } from "./helpers/hydration";
import * as table from "#lib/server/db/schema.js";
import { academicYearOf } from "#lib/shared/membership-years.js";
import { and, desc, eq, gt, inArray, lt } from "drizzle-orm";
import { generateUserId } from "../src/lib/server/auth/utils";

type RoundPeople = Record<"lapsed" | "switched" | "honorary" | "pending" | "lapsedOtherAccount", string>;

/**
 * People for one §8 round, named by a tag the test searches for. Values are their emails, and the
 * last name of each is the tag. Teardown deletes only the rows created here.
 */
const test = dbTest.extend<{ round: { tag: string; endedYear: string; emails: RoundPeople } }>({
  round: async ({ db }, use) => {
    const tag = `not-renewed-${crypto.randomUUID().slice(0, 8)}`;
    const now = new Date();
    const [ended] = await db
      .select()
      .from(table.membership)
      .where(and(eq(table.membership.membershipTypeId, "varsinainen-jasen"), lt(table.membership.endTime, now)))
      .orderBy(desc(table.membership.endTime))
      .limit(1);
    assert(ended, "No ended membership period");
    const [renewal] = await db
      .select()
      .from(table.membership)
      .where(and(eq(table.membership.membershipTypeId, "alumnijasen"), gt(table.membership.startTime, ended.endTime)))
      .limit(1);
    assert(renewal, "No later alumni period");
    const [current] = await db
      .select()
      .from(table.membership)
      .where(
        and(
          eq(table.membership.membershipTypeId, "varsinainen-jasen"),
          lt(table.membership.startTime, now),
          gt(table.membership.endTime, now),
        ),
      )
      .limit(1);
    assert(current, "No current period");

    // Honorary membership as an open-ended period of a type the registry doesn't sell
    const honoraryTypeId = `e2e-honorary-${tag}`;
    const honoraryMembershipId = crypto.randomUUID();
    await db
      .insert(table.membershipType)
      .values({ id: honoraryTypeId, name: { fi: "Kunniajäsen", en: "Honorary member" }, purchasable: false });
    await db.insert(table.membership).values({
      id: honoraryMembershipId,
      membershipTypeId: honoraryTypeId,
      startTime: new Date("2010-08-01"),
      endTime: new Date("2100-07-31"),
    });

    const person = (firstNames: string) => ({
      id: generateUserId(),
      email: `${tag}-${crypto.randomUUID().slice(0, 8)}@example.com`,
      firstNames,
      lastName: tag,
      homeMunicipality: "Espoo",
    });
    const users = {
      lapsed: person("Lapsed"),
      switched: person("Switched"),
      honorary: person("Honorary"),
      // Started a checkout for this period and never paid
      pending: person("Pending"),
      // Same name as the lapsed member and paid this period: a merge suggestion that blocks renewal
      lapsedOtherAccount: person("Lapsed"),
    };
    const member = (userId: string, membershipId: string, status: table.Member["status"]) => ({
      id: crypto.randomUUID(),
      userId,
      membershipId,
      status,
    });
    const members = [
      member(users.lapsed.id, ended.id, "active"),
      member(users.switched.id, ended.id, "active"),
      member(users.switched.id, renewal.id, "awaiting_approval"),
      member(users.honorary.id, ended.id, "active"),
      member(users.honorary.id, honoraryMembershipId, "active"),
      member(users.pending.id, ended.id, "active"),
      member(users.pending.id, current.id, "awaiting_payment"),
      member(users.lapsedOtherAccount.id, current.id, "active"),
    ];
    await db.insert(table.user).values(Object.values(users));
    await db.insert(table.member).values(members);

    await use({
      tag,
      endedYear: ended.startTime.getFullYear().toString(),
      emails: {
        lapsed: users.lapsed.email,
        switched: users.switched.email,
        honorary: users.honorary.email,
        pending: users.pending.email,
        lapsedOtherAccount: users.lapsedOtherAccount.email,
      },
    });

    await db.delete(table.member).where(
      inArray(
        table.member.id,
        members.map((m) => m.id),
      ),
    );
    await db.delete(table.user).where(
      inArray(
        table.user.id,
        Object.values(users).map((u) => u.id),
      ),
    );
    await db.delete(table.membership).where(eq(table.membership.id, honoraryMembershipId));
    await db.delete(table.membershipType).where(eq(table.membershipType.id, honoraryTypeId));
  },
});

// The renewal rule's cases are in tests/unit/renewal.test.ts, and which rows the server resigns or
// skips in tests/integration/renewal.test.ts. This covers the filter, the dialog and their wiring.
test("the not renewed filter lists members who didn't renew, and the dialog skips the rest", async ({
  adminPage,
  round,
}) => {
  const { tag, emails } = round;
  const currentYear = String(academicYearOf(new Date()));
  const rowOf = (email: string) => adminPage.getByRole("row").filter({ hasText: email });
  await adminPage.goto("/fi/admin/members");
  await expect(adminPage.getByRole("heading", { name: "Jäsenrekisteri" })).toBeVisible();
  await waitForHydration(adminPage);
  await adminPage.getByPlaceholder("Hae jäseniä").fill(tag);

  const tab = (status: string) => adminPage.getByTestId(`member-tab-${status}`);
  const yearButton = (name: string) => adminPage.getByTestId("year-filter").getByRole("button", { name, exact: true });

  await tab("not_renewed").click();
  await expect(rowOf(emails.lapsed).getByTestId("renewal-check-badge")).toBeVisible();
  await expect(rowOf(emails.pending)).toBeVisible();
  // Switched to Alumni for this period (awaiting approval), honorary, and paid on this period
  await expect(rowOf(emails.switched)).toBeHidden();
  await expect(rowOf(emails.honorary)).toBeHidden();
  await expect(rowOf(emails.lapsedOtherAccount)).toBeHidden();

  // A year picked in another tab doesn't narrow this one, and opening this one clears it
  await tab("active").click();
  await yearButton(currentYear).click();
  await expect(rowOf(emails.lapsed)).toBeHidden();
  await expect(tab("not_renewed")).toContainText("2");
  await tab("not_renewed").click();
  await expect(rowOf(emails.lapsed)).toBeVisible();
  await expect(adminPage.getByTestId("year-filter")).toBeHidden();
  await tab("active").click();
  await expect(yearButton("Kaikki vuodet")).toHaveAttribute("aria-pressed", "true");

  // Selecting everyone also picks up the honorary and switched members, whose ended rows the dialog skips
  await tab("all").click();
  await expect(rowOf(emails.honorary)).toBeVisible();
  await adminPage.getByTestId("select-all-checkbox").click();

  await expect(adminPage.getByTestId("bulk-deem-resigned-button")).toHaveText("Katso eronneeksi (2)");
  await adminPage.getByTestId("bulk-deem-resigned-button").click();
  const dialog = adminPage.getByRole("alertdialog");
  await expect(dialog.getByTestId("deem-resigned-renewed-skipped")).toHaveText(
    "2 valituista ohitetaan: jäsenyys on uusittu tai jäsen ei maksa jäsenmaksua (kunniajäsen).",
  );
  await expect(dialog.getByRole("listitem")).toHaveText([`Lapsed ${tag} (Tarkista ensin)`, `Pending ${tag}`]);
  await dialog.getByRole("button", { name: "Vahvista" }).click();
  await expect(dialog).toBeHidden();

  await expect(rowOf(emails.lapsed)).toContainText("Eronnut");
  await expect(rowOf(emails.honorary)).toContainText("Aktiivinen");
});

test("the custom export opened from the not renewed filter includes the selected members", async ({
  adminPage,
  round,
}) => {
  await adminPage.goto(`/fi/admin/members?status=not_renewed&search=${round.tag}`);
  await waitForHydration(adminPage);
  await expect(adminPage.getByRole("row").filter({ hasText: round.emails.lapsed })).toBeVisible();
  await adminPage.getByTestId("select-all-checkbox").click();
  await adminPage.getByTestId("export-dropdown-trigger").click();
  await adminPage.getByTestId("export-custom").click();

  const dialog = adminPage.getByRole("alertdialog");
  await expect(dialog.getByText("Viedään 2 jäsentä")).toBeVisible();
  // The pending member's newest row is this period's checkout; the lapsed period still matches
  await dialog.getByLabel("Vuosi:").selectOption(round.endedYear);
  await expect(dialog.getByText("Viedään 2 jäsentä")).toBeVisible();
});
