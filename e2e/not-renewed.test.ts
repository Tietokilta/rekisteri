import { test, expect } from "./fixtures/auth";
import postgres from "postgres";
import { drizzle } from "drizzle-orm/postgres-js";
import * as table from "#lib/server/db/schema.js";
import { relations } from "#lib/server/db/relations.js";
import { and, desc, eq, gt, inArray, lt } from "drizzle-orm";
import { generateUserId } from "../src/lib/server/auth/utils";

/**
 * The board's §8 round: the "not renewed" filter shows active members whose period has ended
 * and who hold no later membership, and the bulk dialog skips renewers and honorary members.
 */
test.describe("Not renewed filter", () => {
  let db: ReturnType<typeof drizzle>;
  let client: ReturnType<typeof postgres>;
  const tag = `not-renewed-${crypto.randomUUID().slice(0, 8)}`;
  const honoraryTypeId = `e2e-honorary-${tag}`;
  const honoraryMembershipId = crypto.randomUUID();
  const users = {
    lapsed: { id: generateUserId(), email: `${tag}-lapsed@example.com`, firstNames: "Lapsed" },
    switched: { id: generateUserId(), email: `${tag}-switched@example.com`, firstNames: "Switched" },
    honorary: { id: generateUserId(), email: `${tag}-honorary@example.com`, firstNames: "Honorary" },
  };
  const memberIds = {
    lapsed: crypto.randomUUID(),
    switchedOld: crypto.randomUUID(),
    switchedNew: crypto.randomUUID(),
    honoraryOld: crypto.randomUUID(),
    honorary: crypto.randomUUID(),
  };

  test.beforeAll(async () => {
    const dbUrl = process.env.DATABASE_URL_TEST;
    if (!dbUrl) throw new Error("DATABASE_URL_TEST not set");
    client = postgres(dbUrl);
    db = drizzle({ client, relations });

    const now = new Date();
    const [ended] = await db
      .select()
      .from(table.membership)
      .where(and(eq(table.membership.membershipTypeId, "varsinainen-jasen"), lt(table.membership.endTime, now)))
      .orderBy(desc(table.membership.endTime))
      .limit(1);
    if (!ended) throw new Error("No ended membership period");
    const [renewal] = await db
      .select()
      .from(table.membership)
      .where(and(eq(table.membership.membershipTypeId, "alumnijasen"), gt(table.membership.startTime, ended.endTime)))
      .limit(1);
    if (!renewal) throw new Error("No later alumni period");

    // Honorary membership as an open-ended period of a type the registry doesn't sell
    await db.insert(table.membershipType).values({
      id: honoraryTypeId,
      name: { fi: "Kunniajäsen", en: "Honorary member" },
      purchasable: false,
    });
    await db.insert(table.membership).values({
      id: honoraryMembershipId,
      membershipTypeId: honoraryTypeId,
      startTime: new Date("2010-08-01"),
      endTime: new Date("2100-07-31"),
    });

    await db
      .insert(table.user)
      .values(Object.values(users).map((u) => ({ ...u, lastName: tag, homeMunicipality: "Espoo" })));
    await db.insert(table.member).values([
      { id: memberIds.lapsed, userId: users.lapsed.id, membershipId: ended.id, status: "active" },
      { id: memberIds.switchedOld, userId: users.switched.id, membershipId: ended.id, status: "active" },
      { id: memberIds.switchedNew, userId: users.switched.id, membershipId: renewal.id, status: "awaiting_approval" },
      { id: memberIds.honoraryOld, userId: users.honorary.id, membershipId: ended.id, status: "active" },
      { id: memberIds.honorary, userId: users.honorary.id, membershipId: honoraryMembershipId, status: "active" },
    ]);
  });

  test.afterAll(async () => {
    await db.delete(table.member).where(inArray(table.member.id, Object.values(memberIds)));
    await db.delete(table.user).where(
      inArray(
        table.user.id,
        Object.values(users).map((u) => u.id),
      ),
    );
    await db.delete(table.membership).where(eq(table.membership.id, honoraryMembershipId));
    await db.delete(table.membershipType).where(eq(table.membershipType.id, honoraryTypeId));
    await client.end();
  });

  test("lists only members who haven't renewed, and the dialog skips the rest", async ({ adminPage }) => {
    await adminPage.goto("/fi/admin/members");
    await expect(adminPage.getByRole("heading", { name: "Jäsenrekisteri" })).toBeVisible();
    await adminPage.getByPlaceholder("Hae jäseniä").fill(tag);

    await adminPage.getByTestId("not-renewed-filter").click();
    await expect(adminPage.getByText(users.lapsed.email)).toBeVisible();
    // Switched to Alumni for the next period (awaiting approval), and honorary
    await expect(adminPage.getByText(users.switched.email)).not.toBeVisible();
    await expect(adminPage.getByText(users.honorary.email)).not.toBeVisible();

    // Selecting every active row picks up the honorary member's ended row too
    await adminPage.getByRole("button", { name: "Aktiivinen" }).click();
    await expect(adminPage.getByText(users.lapsed.email)).toBeVisible();
    await expect(adminPage.getByText(users.honorary.email)).toBeVisible();
    await adminPage.getByTestId("select-all-checkbox").click();

    await expect(adminPage.getByTestId("bulk-deem-resigned-button")).toHaveText("Katso eronneeksi (1)");
    await adminPage.getByTestId("bulk-deem-resigned-button").click();
    const dialog = adminPage.getByRole("alertdialog");
    await expect(dialog.getByTestId("deem-resigned-renewed-skipped")).toHaveText(
      "1 valituista ohitetaan: jäsenyys on uusittu tai jäsen ei maksa jäsenmaksua (kunniajäsen).",
    );
    await expect(dialog.getByRole("listitem")).toHaveText([`Lapsed ${tag}`]);
    await dialog.getByRole("button", { name: "Vahvista" }).click();
    await expect(adminPage.getByTestId("bulk-action-toolbar")).not.toBeVisible();

    const statuses = await db
      .select({ id: table.member.id, status: table.member.status })
      .from(table.member)
      .where(inArray(table.member.id, [memberIds.lapsed, memberIds.honoraryOld]));
    expect(Object.fromEntries(statuses.map((s) => [s.id, s.status]))).toEqual({
      [memberIds.lapsed]: "resigned",
      [memberIds.honoraryOld]: "active",
    });
  });
});
