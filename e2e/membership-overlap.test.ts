import { test, expect } from "./fixtures/isolated-user";
import * as table from "#lib/server/db/schema.js";
import { inArray } from "drizzle-orm";
import { route } from "../src/lib/ROUTES";

// Use existing membership type from seed data
const membershipTypeId = "ulkojasen"; // External member - no student verification required

// Price ID from seed data. The page fetches price metadata from Stripe, which
// e2e tests serve from stripe-mock (see global-setup.ts)
const realStripePriceId = "price_1Sqs7y2a3B4f6jfhHjnWzk9n";

// Which statuses block and the start/end boundary are tested in
// tests/integration/purchase-eligibility.test.ts; this checks the purchase page renders the result.
test("purchase page offers only memberships that start after the user's active one ends", async ({
  isolatedPage,
  isolatedUser,
  db,
}) => {
  const heldId = crypto.randomUUID();
  const otherId = crypto.randomUUID();
  const nextId = crypto.randomUUID();
  try {
    await db.insert(table.membership).values([
      {
        id: heldId,
        membershipTypeId,
        stripePriceId: realStripePriceId,
        startTime: new Date(2180, 7, 1),
        endTime: new Date(2181, 6, 31),
        requiresStudentVerification: false,
      },
      {
        id: nextId,
        membershipTypeId,
        stripePriceId: realStripePriceId,
        startTime: new Date(2181, 7, 1),
        endTime: new Date(2182, 6, 31),
        requiresStudentVerification: false,
      },
    ]);
    const purchase = route("/[locale=locale]/new", { locale: "fi" });
    await isolatedPage.goto(purchase);
    await expect(isolatedPage.getByRole("radio", { name: /1\.8\.2180/ })).toBeVisible();
    await expect(isolatedPage.getByRole("radio", { name: /1\.8\.2181/ })).toBeVisible();

    await db
      .insert(table.member)
      .values({ id: crypto.randomUUID(), userId: isolatedUser.id, membershipId: heldId, status: "active" });

    await isolatedPage.goto(route("/[locale=locale]/join", { locale: "fi" }));
    await expect(isolatedPage.locator(`a[href$="?membership=${heldId}"]`)).toHaveCount(0);
    await expect(isolatedPage.locator(`a[href$="?membership=${nextId}"]`)).toBeVisible();

    await isolatedPage.goto(purchase);

    // Date format: d.M.yyyy in Finnish
    await expect(isolatedPage.getByText(/^Jäsenkausi 1\.8\.2181/)).toBeVisible();
    await expect(isolatedPage.getByText(/1\.8\.2181/)).toHaveCount(1);
    await expect(isolatedPage.getByText(/1\.8\.2180/)).toBeHidden();

    await isolatedPage.goto(`${route("/[locale=locale]/new", { locale: "fi" })}?membership=${heldId}`);
    await expect(isolatedPage).toHaveURL(route("/[locale=locale]", { locale: "fi" }));
    const notice = isolatedPage.getByRole("status").filter({ hasText: "Olet jo jäsen" });
    await expect(notice).toContainText("Uutta maksua ei veloitettu.");
    await expect(notice).toContainText("1.8.2180");
    await notice.getByRole("button").click();
    await expect(notice).toBeHidden();
    await isolatedPage.reload();
    await expect(notice).toBeHidden();

    await db.insert(table.membership).values({
      id: otherId,
      membershipTypeId: "kannatusjasen",
      stripePriceId: realStripePriceId,
      startTime: new Date(2180, 7, 1),
      endTime: new Date(2181, 6, 31),
      requiresStudentVerification: false,
    });
    await isolatedPage.goto(`${purchase}?membership=${otherId}`);
    await expect(isolatedPage).toHaveURL(route("/[locale=locale]", { locale: "fi" }));
    await expect(notice).toContainText("Ulkojäsen");
    await expect(notice).toContainText("1.8.2180");
    await expect(notice).toContainText("Uutta maksua ei veloitettu.");
  } finally {
    await db.delete(table.member).where(inArray(table.member.membershipId, [heldId, nextId]));
    await db.delete(table.membership).where(inArray(table.membership.id, [heldId, otherId, nextId]));
  }
});
