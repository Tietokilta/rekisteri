import assert from "node:assert";
import { test, expect } from "./fixtures/isolated-user";
import type { Page } from "@playwright/test";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import * as table from "#lib/server/db/schema.js";
import { eq, and, isNotNull, gt } from "drizzle-orm";
import { route } from "../src/lib/ROUTES";
import { generateUserId } from "../src/lib/server/auth/utils";
import type { Schema } from "../src/lib/server/db";
import { waitForHydration } from "./helpers/hydration";
import { sentEmailsTo } from "./helpers/outbox";

async function getStudentMembership(db: PostgresJsDatabase<Schema>) {
  const [membership] = await db
    .select()
    .from(table.membership)
    .where(
      and(
        isNotNull(table.membership.stripePriceId),
        gt(table.membership.endTime, new Date()),
        eq(table.membership.requiresStudentVerification, true),
      ),
    )
    .limit(1);
  assert(membership, "No student-verification membership with Stripe price found in seed data");
  return membership;
}

async function openStudentVerification(page: Page, membershipId: string) {
  await page.goto(route("/[locale=locale]/new", { locale: "fi" }));
  await waitForHydration(page);
  await page.locator(`input[type="radio"][value="${membershipId}"]`).check();
}

async function sendAndEnterCode(page: Page, db: PostgresJsDatabase<Schema>, email: string) {
  await page.getByLabel(/aalto\.fi-sähköpostiosoite/i).fill(email);
  await page.getByRole("button", { name: /lähetä koodi/i }).click();
  await expect(page.getByText(/lähetimme 8-merkkisen koodin/i)).toBeVisible();

  const [otp] = await db.select().from(table.emailOTP).where(eq(table.emailOTP.email, email));
  assert(otp, "OTP not found");
  await page.getByTestId("student-email-otp").pressSequentially(otp.code);
}

// The aalto.fi address only shows as verified once signed in to the account that owns it
async function expectSignedInAs(page: Page, email: string) {
  await expect(page.getByTestId("student-email-verified")).toContainText(email);
}

async function createUser(db: PostgresJsDatabase<Schema>, email: string) {
  const id = generateUserId();
  await db.insert(table.user).values({ id, email, firstNames: "Old", lastName: "Account", homeMunicipality: "Espoo" });
  return id;
}

async function deleteUser(db: PostgresJsDatabase<Schema>, id: string) {
  await db.delete(table.session).where(eq(table.session.userId, id));
  await db.delete(table.member).where(eq(table.member.userId, id));
  await db.delete(table.auditLog).where(eq(table.auditLog.userId, id));
  await db.delete(table.user).where(eq(table.user.id, id));
}

test.describe("Student email verification on the membership page", () => {
  test("verifies the aalto.fi email without leaving the page", async ({ isolatedPage, isolatedUser, db }) => {
    const membership = await getStudentMembership(db);
    const email = `test-inline-${crypto.randomUUID()}@aalto.fi`;

    try {
      await openStudentVerification(isolatedPage, membership.id);
      const buyButton = isolatedPage.getByRole("button", { name: /osta jäsenyys/i });
      await expect(buyButton).toBeDisabled();
      await expect(buyButton).toHaveAccessibleDescription(/vahvista aalto\.fi-sähköpostiosoitteesi/i);

      await sendAndEnterCode(isolatedPage, db, email);

      await expect(isolatedPage.getByTestId("student-email-verified")).toContainText(email);
      await expect(isolatedPage).toHaveURL(/\/fi\/new$/);
      // Form state is kept because the page never changed
      await expect(isolatedPage.locator(`input[type="radio"][value="${membership.id}"]`)).toBeChecked();
      await expect(buyButton).toBeEnabled();
      await expect(buyButton).toHaveAccessibleDescription(
        /ostamalla tämän jäsenyyden vahvistat, että opiskelet aalto-yliopistossa/i,
      );
    } finally {
      await db.delete(table.emailOTP).where(eq(table.emailOTP.email, email));
      await db.delete(table.secondaryEmail).where(eq(table.secondaryEmail.userId, isolatedUser.id));
    }
  });

  test("rejects addresses on other domains", async ({ isolatedPage, db }) => {
    const membership = await getStudentMembership(db);
    await openStudentVerification(isolatedPage, membership.id);

    await isolatedPage.getByLabel(/aalto\.fi-sähköpostiosoite/i).fill("someone@example.com");
    await isolatedPage.getByRole("button", { name: /lähetä koodi/i }).click();
    await expect(isolatedPage.getByText(/syötä aalto\.fi-sähköpostiosoitteesi/i)).toBeVisible();
  });

  test("offers to merge the empty account into the one that already owns the address, and emails both", async ({
    isolatedPage,
    isolatedUser,
    db,
  }) => {
    const membership = await getStudentMembership(db);
    const email = `test-owned-${crypto.randomUUID()}@aalto.fi`;
    const ownerId = await createUser(db, email);

    try {
      const href = `${route("/[locale=locale]/new", { locale: "fi" })}?membership=${membership.id}`;
      const external = await db.query.membership.findFirst({
        where: { requiresStudentVerification: false, stripePriceId: { isNotNull: true }, endTime: { gt: new Date() } },
      });
      assert(external);
      await isolatedPage.goto(`${route("/[locale=locale]/new", { locale: "fi" })}?membership=${external.id}`);
      await expect(isolatedPage.locator(`input[value="${external.id}"]`)).toBeChecked();
      await isolatedPage.locator(`input[value="${membership.id}"]`).check();

      // Sending the code looks the same as for any other address
      await sendAndEnterCode(isolatedPage, db, email);

      const conflict = isolatedPage.getByTestId("email-account-conflict");
      await expect(conflict).toContainText(/tämä sähköpostiosoite kuuluu jo toiselle tilille/i);
      // Says before the click that the accounts merge
      await expect(conflict).toContainText(
        `Voit yhdistää nykyisen tilisi osoitteen ${email} tiliin. Osoite ${isolatedUser.email} lisätään tilin kirjautumisosoitteeksi`,
      );
      await expect(conflict.getByRole("button", { name: /siirry toiselle tilille/i })).toBeHidden();
      await conflict.getByRole("button", { name: /yhdistä tilit/i }).click();

      await expectSignedInAs(isolatedPage, email);
      await expect(isolatedPage).toHaveURL(href);
      const notice = isolatedPage.getByTestId("account-switch-notice");
      await expect(notice).toContainText(email);
      await expect(notice).toContainText(
        `Tilit yhdistettiin. Osoite ${isolatedUser.email} on nyt tämän tilin kirjautumisosoite`,
      );

      await expect(isolatedPage.getByTestId("personal-email-prompt")).toBeHidden();

      // Each address gets its own email, saying when and on what device, what to do and who to contact
      const sentWith = (to: string, subject: string) => () =>
        sentEmailsTo(to).filter((sent) => sent.subject.endsWith(subject));
      // Like "28.11.2026 klo 19.42 (Chrome, Linux)"; the device depends on the browser
      const when = String.raw`\d{1,2}\.\d{1,2}\.\d{4} klo \d{1,2}\.\d{2}( \([^()]+\))?`;
      const contact = /yhteyttä hallitukseen: \S+@\S+/;
      const emailsLink = /^https?:\/\/\S+\/fi\/settings\/account#emails$/m;

      const ownerEmails = sentWith(email, "tilillesi lisättiin sähköpostiosoite");
      await expect.poll(() => ownerEmails().length).toBe(1);
      const ownerText = ownerEmails()[0]?.text ?? "";
      expect(ownerText).toContain(
        `Tilillesi ${email} lisättiin sähköpostiosoite ${isolatedUser.email}, jolla voi nyt kirjautua tilillesi.`,
      );
      expect(ownerText).toMatch(new RegExp(`^Aika: ${when}$`, "m"));
      expect(ownerText).toContain("Jos teit tämän itse, sinun ei tarvitse tehdä mitään.");
      expect(ownerText).toMatch(emailsLink);
      expect(ownerText).toContain("Poistaminen kirjaa samalla muut laitteet ulos.");
      expect(ownerText).toContain("avainkoodeja");
      expect(ownerText).toMatch(contact);

      const movedEmails = sentWith(isolatedUser.email, "sähköpostiosoitteesi siirrettiin toiselle tilille");
      await expect.poll(() => movedEmails().length).toBe(1);
      const movedText = movedEmails()[0]?.text ?? "";
      expect(movedText).toContain(`Sähköpostiosoitteesi ${isolatedUser.email} siirrettiin tilille ${email},`);
      expect(movedText).toMatch(new RegExp(`^Aika: ${when}$`, "m"));
      expect(movedText).toContain("Jos teit tämän itse, sinun ei tarvitse tehdä mitään.");
      expect(movedText).toMatch(emailsLink);
      expect(movedText).toMatch(contact);
    } finally {
      await db.delete(table.emailOTP).where(eq(table.emailOTP.email, email));
      await deleteUser(db, ownerId);
    }
  });

  test("keeps the account that is left if it has a membership", async ({ isolatedPage, isolatedUser, db }) => {
    const membership = await getStudentMembership(db);
    const email = `test-owned-${crypto.randomUUID()}@aalto.fi`;
    const ownerId = await createUser(db, email);
    const [pastMembership] = await db
      .select()
      .from(table.membership)
      .where(eq(table.membership.membershipTypeId, membership.membershipTypeId))
      .limit(1);
    assert(pastMembership, "No membership found");
    await db.insert(table.member).values({
      id: crypto.randomUUID(),
      userId: isolatedUser.id,
      membershipId: pastMembership.id,
      status: "resigned",
    });

    try {
      await db.insert(table.member).values({
        id: crypto.randomUUID(),
        userId: ownerId,
        membershipId: membership.id,
        status: "active",
      });
      await isolatedPage.goto(`${route("/[locale=locale]/new", { locale: "fi" })}?membership=${membership.id}`);
      await sendAndEnterCode(isolatedPage, db, email);
      // Says before the click that the accounts stay separate, and who can merge them
      const conflict = isolatedPage.getByTestId("email-account-conflict");
      await expect(conflict).toContainText(`Nykyinen tilisi (${isolatedUser.email}) säilyy erillisenä`);
      await expect(conflict).toContainText(/hallitus voi yhdistää tilit pyynnöstä/i);
      await expect(conflict.getByRole("button", { name: /yhdistä tilit/i })).toBeHidden();
      await isolatedPage.getByRole("button", { name: /siirry toiselle tilille/i }).click();
      await expect(isolatedPage).toHaveURL(route("/[locale=locale]", { locale: "fi" }));
      await expect(isolatedPage.getByTestId("account-switch-notice")).toContainText(
        `Aiempi tilisi säilyy ennallaan. Pääset siihen kirjautumalla osoitteella ${isolatedUser.email}.`,
      );

      // Shown once
      await isolatedPage.reload();
      await expect(isolatedPage.getByTestId("personal-email-prompt")).toBeVisible();
      await expect(isolatedPage.getByTestId("account-switch-notice")).toBeHidden();

      // Switching without merging emails no one
      expect(sentEmailsTo(isolatedUser.email)).toHaveLength(0);
      expect(
        sentEmailsTo(email).filter((sent) => sent.subject.endsWith("tilillesi lisättiin sähköpostiosoite")),
      ).toHaveLength(0);
    } finally {
      await db.delete(table.emailOTP).where(eq(table.emailOTP.email, email));
      await deleteUser(db, ownerId);
    }
  });

  test("a code that expires on the conflict screen can be replaced with a new one", async ({ isolatedPage, db }) => {
    const membership = await getStudentMembership(db);
    const email = `test-owned-${crypto.randomUUID()}@aalto.fi`;
    const ownerId = await createUser(db, email);

    try {
      await openStudentVerification(isolatedPage, membership.id);
      await sendAndEnterCode(isolatedPage, db, email);
      await expect(isolatedPage.getByTestId("email-account-conflict")).toBeVisible();

      await db
        .update(table.emailOTP)
        .set({ expiresAt: new Date(Date.now() - 1000) })
        .where(eq(table.emailOTP.email, email));
      await isolatedPage.getByRole("button", { name: /yhdistä tilit/i }).click();

      // A new code was sent; entering it leads back to the switch
      await expect(isolatedPage.getByText(/lähetimme uuden koodin/i)).toBeVisible();
      const [otp] = await db
        .select()
        .from(table.emailOTP)
        .where(and(eq(table.emailOTP.email, email), gt(table.emailOTP.expiresAt, new Date())));
      assert(otp, "New OTP not found");
      await isolatedPage.getByTestId("student-email-otp").pressSequentially(otp.code);
      await isolatedPage.getByRole("button", { name: /yhdistä tilit/i }).click();
      await expectSignedInAs(isolatedPage, email);
    } finally {
      await db.delete(table.emailOTP).where(eq(table.emailOTP.email, email));
      await deleteUser(db, ownerId);
    }
  });
});

test.describe("Adding an email in settings", () => {
  test("only reveals that an address has its own account after the code is verified", async ({ isolatedPage, db }) => {
    const email = `test-settings-owned-${crypto.randomUUID()}@example.com`;
    const ownerId = await createUser(db, email);

    try {
      await isolatedPage.goto(route("/[locale=locale]/settings/emails/add", { locale: "fi" }));
      await isolatedPage.fill('input[type="email"]', email);
      await isolatedPage.getByTestId("submit-add-email").click();

      // Same response as for an unused address
      await isolatedPage.waitForURL(/settings\/emails\/verify/);

      const [otp] = await db.select().from(table.emailOTP).where(eq(table.emailOTP.email, email));
      assert(otp, "OTP not found");
      await isolatedPage.getByTestId("otp-input").pressSequentially(otp.code);

      await expect(isolatedPage.getByTestId("email-account-conflict")).toBeVisible();

      // The code entered above signs in to the other account
      await isolatedPage.getByRole("button", { name: /yhdistä tilit/i }).click();
      await expect(isolatedPage.getByTestId("account-switch-notice")).toContainText(email);
      await expect(isolatedPage).toHaveURL(/\/fi$/);
    } finally {
      await db.delete(table.emailOTP).where(eq(table.emailOTP.email, email));
      await deleteUser(db, ownerId);
    }
  });
});
