import { test, expect } from "./fixtures/isolated-user";
import type { Page } from "@playwright/test";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import * as table from "#lib/server/db/schema.js";
import { eq, and, isNotNull, gt, inArray } from "drizzle-orm";
import { route } from "../src/lib/ROUTES";
import { generateUserId } from "../src/lib/server/auth/utils";
import { hashClientSecret } from "../src/lib/server/oidc/secret";
import type { Schema } from "../src/lib/server/db";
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
  if (!membership) throw new Error("No student-verification membership with Stripe price found in seed data");
  return membership;
}

async function openStudentVerification(page: Page, membershipId: string) {
  await page.goto(route("/[locale=locale]/new", { locale: "fi" }), { waitUntil: "networkidle" });
  await page.locator(`input[type="radio"][value="${membershipId}"]`).check();
}

async function sendAndEnterCode(page: Page, db: PostgresJsDatabase<Schema>, email: string) {
  await page.getByLabel(/aalto\.fi-sähköpostiosoite/i).fill(email);
  await page.getByRole("button", { name: /lähetä koodi/i }).click();
  await expect(page.getByText(/lähetimme 8-merkkisen koodin/i)).toBeVisible();

  const [otp] = await db.select().from(table.emailOTP).where(eq(table.emailOTP.email, email));
  if (!otp) throw new Error("OTP not found");
  await page.getByTestId("student-email-otp").pressSequentially(otp.code);
}

function escapeRegExp(text: string) {
  return text.replaceAll(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`);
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
      await openStudentVerification(isolatedPage, membership.id);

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
      const notice = isolatedPage.getByTestId("account-switch-notice");
      await expect(notice).toContainText(email);
      await expect(notice).toContainText(
        `Tilit yhdistettiin. Osoite ${isolatedUser.email} on nyt tämän tilin kirjautumisosoite`,
      );

      // The address the empty account signed in with now leads to the other account
      const [movedEmail] = await db
        .select()
        .from(table.secondaryEmail)
        .where(eq(table.secondaryEmail.email, isolatedUser.email));
      expect(movedEmail).toMatchObject({ userId: ownerId, expiresAt: null });
      expect(movedEmail?.verifiedAt).not.toBeNull();
      await expect(isolatedPage.getByTestId("personal-email-prompt")).toBeHidden();

      // The empty account that was left behind is gone, and the switch is audited
      const [leftAccount] = await db.select().from(table.user).where(eq(table.user.id, isolatedUser.id));
      expect(leftAccount).toBeUndefined();
      const [audit] = await db
        .select()
        .from(table.auditLog)
        .where(and(eq(table.auditLog.userId, ownerId), eq(table.auditLog.action, "auth.account_switch")));
      expect(audit?.metadata).toMatchObject({ fromUserId: isolatedUser.id, deletedFromAccount: true });

      // Each address gets its own email, saying when and on what device, what to do and who to contact
      const sentWith = (to: string, subject: string) => () =>
        sentEmailsTo(to).filter((sent) => sent.subject.endsWith(subject));
      // Like "28.11.2026 klo 19.42 (Chrome, Linux)"; the device depends on the browser
      const when = String.raw`\d{1,2}\.\d{1,2}\.\d{4} klo \d{1,2}\.\d{2}( \([^()]+\))?`;
      // Starts a sentence in the owner email and follows a comma in the other
      const contact = /ota yhteyttä hallitukseen: \S+@\S+/i;

      const ownerEmails = sentWith(email, "tiliisi lisättiin kirjautumisosoite");
      await expect.poll(() => ownerEmails().length).toBe(1);
      const ownerText = ownerEmails()[0]?.text ?? "";
      expect(ownerText).toMatch(
        new RegExp(
          `Osoite ${escapeRegExp(isolatedUser.email)} lisättiin tilisi \\(${escapeRegExp(email)}\\) kirjautumisosoitteeksi ${when}\\.`,
        ),
      );
      expect(ownerText).toContain("Jos se olit sinä, sinun ei tarvitse tehdä mitään.");
      expect(ownerText).toMatch(/poista se tililtäsi: https?:\/\/\S+\/fi\/settings\/account#emails$/m);
      expect(ownerText).toContain("Poistaminen kirjaa ulos myös muut laitteet");
      expect(ownerText).toMatch(/avainkoodisi: https?:\/\/\S+\/fi\/settings\/account#passkeys$/m);
      expect(ownerText).toMatch(contact);

      const movedEmails = sentWith(isolatedUser.email, "osoitteesi liitettiin toiseen tiliin");
      await expect.poll(() => movedEmails().length).toBe(1);
      const movedText = movedEmails()[0]?.text ?? "";
      expect(movedText).toMatch(
        new RegExp(
          `Osoitteesi ${escapeRegExp(isolatedUser.email)} liitettiin tiliin ${escapeRegExp(email)} ${when}\\.`,
        ),
      );
      expect(movedText).toContain("Jos se olit sinä, sinun ei tarvitse tehdä mitään.");
      expect(movedText).toMatch(/poista osoitteesi tililtä: https?:\/\/\S+\/fi\/settings\/account#emails,/);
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
    if (!pastMembership) throw new Error("No membership found");
    await db.insert(table.member).values({
      id: crypto.randomUUID(),
      userId: isolatedUser.id,
      membershipId: pastMembership.id,
      status: "resigned",
    });

    try {
      await openStudentVerification(isolatedPage, membership.id);
      await sendAndEnterCode(isolatedPage, db, email);
      // Says before the click that the accounts stay separate, and who can merge them
      const conflict = isolatedPage.getByTestId("email-account-conflict");
      await expect(conflict).toContainText(`Nykyinen tilisi (${isolatedUser.email}) säilyy erillisenä`);
      await expect(conflict).toContainText(/hallitus voi yhdistää tilit pyynnöstä/i);
      await expect(conflict.getByRole("button", { name: /yhdistä tilit/i })).toBeHidden();
      await isolatedPage.getByRole("button", { name: /siirry toiselle tilille/i }).click();
      await expect(isolatedPage.getByTestId("personal-email-prompt")).toBeVisible();
      await expect(isolatedPage.getByTestId("account-switch-notice")).toContainText(
        `Aiempi tilisi säilyy ennallaan. Pääset siihen kirjautumalla osoitteella ${isolatedUser.email}.`,
      );

      // Shown once
      await isolatedPage.reload();
      await expect(isolatedPage.getByTestId("personal-email-prompt")).toBeVisible();
      await expect(isolatedPage.getByTestId("account-switch-notice")).toBeHidden();

      const [leftAccount] = await db.select().from(table.user).where(eq(table.user.id, isolatedUser.id));
      expect(leftAccount).toBeDefined();

      // Switching without merging emails no one
      expect(sentEmailsTo(isolatedUser.email)).toHaveLength(0);
      expect(
        sentEmailsTo(email).filter((sent) => sent.subject.endsWith("tiliisi lisättiin kirjautumisosoite")),
      ).toHaveLength(0);
    } finally {
      await db.delete(table.emailOTP).where(eq(table.emailOTP.email, email));
      await deleteUser(db, ownerId);
    }
  });

  test("doesn't merge if the account became empty after the prompt said it stays separate", async ({
    isolatedPage,
    isolatedUser,
    db,
  }) => {
    const membership = await getStudentMembership(db);
    const email = `test-owned-${crypto.randomUUID()}@aalto.fi`;
    const ownerId = await createUser(db, email);
    await db.insert(table.member).values({
      id: crypto.randomUUID(),
      userId: isolatedUser.id,
      membershipId: membership.id,
      status: "resigned",
    });

    try {
      await openStudentVerification(isolatedPage, membership.id);
      await sendAndEnterCode(isolatedPage, db, email);
      const conflict = isolatedPage.getByTestId("email-account-conflict");
      await expect(conflict).toContainText("säilyy erillisenä");

      // E.g. removed in another tab while the prompt is open
      await db.delete(table.member).where(eq(table.member.userId, isolatedUser.id));
      await conflict.getByRole("button", { name: /siirry toiselle tilille/i }).click();

      // Nothing happened; the prompt now says the accounts merge and asks again
      await expect(conflict).toContainText("Tilisi tiedot muuttuivat sillä välin");
      await expect(conflict).toContainText(`Voit yhdistää nykyisen tilisi osoitteen ${email} tiliin`);
      const [stillThere] = await db.select().from(table.user).where(eq(table.user.id, isolatedUser.id));
      expect(stillThere).toBeDefined();

      // The same code still works
      await conflict.getByRole("button", { name: /yhdistä tilit/i }).click();
      await expectSignedInAs(isolatedPage, email);
      const [leftAccount] = await db.select().from(table.user).where(eq(table.user.id, isolatedUser.id));
      expect(leftAccount).toBeUndefined();
    } finally {
      await db.delete(table.emailOTP).where(eq(table.emailOTP.email, email));
      await deleteUser(db, ownerId);
    }
  });

  test("keeps the account that is left if it has signed in to an app", async ({ isolatedPage, isolatedUser, db }) => {
    const membership = await getStudentMembership(db);
    const email = `test-owned-${crypto.randomUUID()}@aalto.fi`;
    const ownerId = await createUser(db, email);
    const clientId = `e2e-switch-${crypto.randomUUID()}`;
    await db.insert(table.oidcClient).values({
      clientId,
      name: "E2E Switch Client",
      clientSecret: hashClientSecret("sec_e2e_switch"),
      redirectUris: ["http://localhost/callback"],
      scopes: ["openid"],
    });
    await db
      .insert(table.oidcConsent)
      .values({ id: crypto.randomUUID(), userId: isolatedUser.id, clientId, scopes: ["openid"] });

    try {
      await openStudentVerification(isolatedPage, membership.id);
      await sendAndEnterCode(isolatedPage, db, email);
      await isolatedPage.getByRole("button", { name: /siirry toiselle tilille/i }).click();
      await expect(isolatedPage.getByTestId("personal-email-prompt")).toBeVisible();

      const [leftAccount] = await db.select().from(table.user).where(eq(table.user.id, isolatedUser.id));
      expect(leftAccount).toBeDefined();
    } finally {
      await db.delete(table.oidcClient).where(eq(table.oidcClient.clientId, clientId));
      await db.delete(table.emailOTP).where(eq(table.emailOTP.email, email));
      await deleteUser(db, ownerId);
    }
  });

  test("wrong guesses before the right code don't block switching accounts", async ({ isolatedPage, db }) => {
    const membership = await getStudentMembership(db);
    const email = `test-owned-${crypto.randomUUID()}@aalto.fi`;
    const ownerId = await createUser(db, email);

    try {
      await openStudentVerification(isolatedPage, membership.id);
      await isolatedPage.getByLabel(/aalto\.fi-sähköpostiosoite/i).fill(email);
      await isolatedPage.getByRole("button", { name: /lähetä koodi/i }).click();
      const otpInput = isolatedPage.getByTestId("student-email-otp");
      await expect(otpInput).toBeVisible();

      // 4 of the 5 attempts go to wrong codes
      for (let i = 0; i < 4; i++) {
        await otpInput.pressSequentially("ZZZZZZZZ");
        await expect(isolatedPage.getByText(/virheellinen/i)).toBeVisible();
        await otpInput.press("ControlOrMeta+a");
        await otpInput.press("Backspace");
      }

      const [otp] = await db.select().from(table.emailOTP).where(eq(table.emailOTP.email, email));
      if (!otp) throw new Error("OTP not found");
      await otpInput.pressSequentially(otp.code);
      await isolatedPage.getByRole("button", { name: /yhdistä tilit/i }).click();
      await expectSignedInAs(isolatedPage, email);
    } finally {
      await db.delete(table.emailOTP).where(eq(table.emailOTP.email, email));
      await deleteUser(db, ownerId);
    }
  });

  test("the profile filled in on the removed account carries over", async ({ isolatedPage, isolatedUser, db }) => {
    const membership = await getStudentMembership(db);
    const email = `test-owned-${crypto.randomUUID()}@aalto.fi`;
    const ownerId = generateUserId();
    await db.insert(table.user).values({ id: ownerId, email });
    await db
      .update(table.user)
      .set({ preferredName: "Teme", preferredLanguage: "english", isAllowedEmails: true })
      .where(eq(table.user.id, isolatedUser.id));

    try {
      await openStudentVerification(isolatedPage, membership.id);
      await sendAndEnterCode(isolatedPage, db, email);
      await isolatedPage.getByRole("button", { name: /yhdistä tilit/i }).click();
      await expectSignedInAs(isolatedPage, email);

      const [owner] = await db.select().from(table.user).where(eq(table.user.id, ownerId));
      expect(owner).toMatchObject({
        firstNames: "Test",
        lastName: "User",
        homeMunicipality: "Helsinki",
        preferredName: "Teme",
        preferredLanguage: "english",
        isAllowedEmails: true,
      });
    } finally {
      await db.delete(table.emailOTP).where(eq(table.emailOTP.email, email));
      await deleteUser(db, ownerId);
    }
  });

  test("a mistyped address left behind doesn't hide the verified one", async ({ isolatedPage, isolatedUser, db }) => {
    const membership = await getStudentMembership(db);
    const typo = `test-typo-${crypto.randomUUID()}@aalto.fi`;
    const email = `test-inline-${crypto.randomUUID()}@aalto.fi`;

    try {
      await openStudentVerification(isolatedPage, membership.id);
      await isolatedPage.getByLabel(/aalto\.fi-sähköpostiosoite/i).fill(typo);
      await isolatedPage.getByRole("button", { name: /lähetä koodi/i }).click();
      await isolatedPage.getByRole("button", { name: /vaihda osoite/i }).click();
      await sendAndEnterCode(isolatedPage, db, email);
      await expect(isolatedPage.getByTestId("student-email-verified")).toContainText(email);

      await isolatedPage.reload();
      await expect(isolatedPage.getByTestId("student-email-verified")).toContainText(email);
    } finally {
      await db.delete(table.emailOTP).where(inArray(table.emailOTP.email, [typo, email]));
      await db.delete(table.secondaryEmail).where(eq(table.secondaryEmail.userId, isolatedUser.id));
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
      if (!otp) throw new Error("New OTP not found");
      await isolatedPage.getByTestId("student-email-otp").pressSequentially(otp.code);
      await isolatedPage.getByRole("button", { name: /yhdistä tilit/i }).click();
      await expectSignedInAs(isolatedPage, email);
    } finally {
      await db.delete(table.emailOTP).where(eq(table.emailOTP.email, email));
      await deleteUser(db, ownerId);
    }
  });

  test("after the code's cookie has expired on the conflict screen, it starts over", async ({ isolatedPage, db }) => {
    const membership = await getStudentMembership(db);
    const email = `test-owned-${crypto.randomUUID()}@aalto.fi`;
    const ownerId = await createUser(db, email);

    try {
      await openStudentVerification(isolatedPage, membership.id);
      await sendAndEnterCode(isolatedPage, db, email);
      await expect(isolatedPage.getByTestId("email-account-conflict")).toBeVisible();

      await isolatedPage.context().clearCookies({ name: "email_otp" });
      await isolatedPage.getByRole("button", { name: /yhdistä tilit/i }).click();
      await expect(isolatedPage.getByRole("button", { name: /lähetä koodi/i })).toBeVisible();
    } finally {
      await db.delete(table.emailOTP).where(eq(table.emailOTP.email, email));
      await deleteUser(db, ownerId);
    }
  });

  test("a code entered after its cookie has expired asks for a new one", async ({ isolatedPage, isolatedUser, db }) => {
    const membership = await getStudentMembership(db);
    const email = `test-inline-${crypto.randomUUID()}@aalto.fi`;

    try {
      await openStudentVerification(isolatedPage, membership.id);
      await isolatedPage.getByLabel(/aalto\.fi-sähköpostiosoite/i).fill(email);
      await isolatedPage.getByRole("button", { name: /lähetä koodi/i }).click();
      const otpInput = isolatedPage.getByTestId("student-email-otp");
      await expect(otpInput).toBeVisible();

      await isolatedPage.context().clearCookies({ name: "email_otp" });
      await otpInput.pressSequentially("ZZZZZZZZ");
      await expect(isolatedPage.getByText(/koodi on vanhentunut/i)).toBeVisible();

      await isolatedPage.getByRole("button", { name: /lähetä uusi koodi/i }).click();
      await expect(isolatedPage.getByText(/lähetimme uuden koodin/i)).toBeVisible();
      const [otp] = await db.select().from(table.emailOTP).where(eq(table.emailOTP.email, email));
      if (!otp) throw new Error("OTP not found");
      await otpInput.press("ControlOrMeta+a");
      await otpInput.press("Backspace");
      await otpInput.pressSequentially(otp.code);
      await expect(isolatedPage.getByTestId("student-email-verified")).toContainText(email);
    } finally {
      await db.delete(table.emailOTP).where(eq(table.emailOTP.email, email));
      await db.delete(table.secondaryEmail).where(eq(table.secondaryEmail.userId, isolatedUser.id));
    }
  });

  test("switching to an account whose aalto.fi verification expired renews it", async ({ isolatedPage, db }) => {
    const membership = await getStudentMembership(db);
    const email = `test-owned-${crypto.randomUUID()}@aalto.fi`;
    const ownerId = await createUser(db, `test-owner-${crypto.randomUUID()}@example.com`);
    const yearAgo = new Date(Date.now() - 365 * 24 * 60 * 60 * 1000);
    await db.insert(table.secondaryEmail).values({
      id: crypto.randomUUID(),
      userId: ownerId,
      email,
      domain: "aalto.fi",
      verifiedAt: yearAgo,
      expiresAt: new Date(yearAgo.getTime() + 180 * 24 * 60 * 60 * 1000),
    });

    try {
      await openStudentVerification(isolatedPage, membership.id);
      await sendAndEnterCode(isolatedPage, db, email);
      await isolatedPage.getByRole("button", { name: /yhdistä tilit/i }).click();
      await expectSignedInAs(isolatedPage, email);
    } finally {
      await db.delete(table.emailOTP).where(eq(table.emailOTP.email, email));
      await deleteUser(db, ownerId);
    }
  });
});

test.describe("Adding an email in settings", () => {
  test("only reveals that an address has its own account after the code is verified", async ({
    isolatedPage,
    isolatedUser,
    db,
  }) => {
    const email = `test-settings-owned-${crypto.randomUUID()}@example.com`;
    const ownerId = await createUser(db, email);

    try {
      await isolatedPage.goto(route("/[locale=locale]/settings/emails/add", { locale: "fi" }));
      await isolatedPage.fill('input[type="email"]', email);
      await isolatedPage.getByTestId("submit-add-email").click();

      // Same response as for an unused address
      await isolatedPage.waitForURL(/settings\/emails\/verify/);

      const [otp] = await db.select().from(table.emailOTP).where(eq(table.emailOTP.email, email));
      if (!otp) throw new Error("OTP not found");
      await isolatedPage.getByTestId("otp-input").pressSequentially(otp.code);

      await expect(isolatedPage.getByTestId("email-account-conflict")).toBeVisible();
      // The address was not added to this account
      const claims = await db
        .select()
        .from(table.secondaryEmail)
        .where(and(eq(table.secondaryEmail.userId, isolatedUser.id), eq(table.secondaryEmail.email, email)));
      expect(claims).toHaveLength(0);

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
