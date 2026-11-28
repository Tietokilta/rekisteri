import { test, expect } from "./fixtures/isolated-user";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import * as table from "#lib/server/db/schema.js";
import { eq } from "drizzle-orm";
import { encodeBase64url } from "@oslojs/encoding";
import { route } from "../src/lib/ROUTES";
import { hashSessionToken } from "../src/lib/server/auth/utils";
import type { Schema } from "../src/lib/server/db";

// A session on another device, as if the account were signed in elsewhere
async function createOtherSession(db: PostgresJsDatabase<Schema>, userId: string) {
  const id = hashSessionToken(encodeBase64url(crypto.getRandomValues(new Uint8Array(18))));
  await db.insert(table.session).values({ id, userId, expiresAt: new Date(Date.now() + 1000 * 60 * 60 * 24) });
  return id;
}

async function sessionIds(db: PostgresJsDatabase<Schema>, userId: string) {
  const rows = await db.select({ id: table.session.id }).from(table.session).where(eq(table.session.userId, userId));
  return rows.map((row) => row.id);
}

test.describe("Signing out other devices", () => {
  // Audit entries reference the user, so the fixture can't delete it while they exist
  test.afterEach(async ({ db, isolatedUser }) => {
    await db.delete(table.auditLog).where(eq(table.auditLog.userId, isolatedUser.id));
  });

  test("signs out every other session from the account page and keeps this one", async ({
    isolatedPage,
    isolatedUser,
    db,
  }) => {
    const other = await createOtherSession(db, isolatedUser.id);

    await isolatedPage.goto(route("/[locale=locale]/settings/account", { locale: "fi" }));
    const card = isolatedPage.getByTestId("sign-out-other-devices");
    await expect(card.getByTestId("other-sessions-count")).toHaveText("Olet kirjautuneena 1 muulla laitteella.");

    await card.getByRole("button", { name: /kirjaudu ulos muilta laitteilta/i }).click();
    const confirm = isolatedPage.getByRole("alertdialog");
    await expect(confirm).toContainText("Tämä laite pysyy kirjautuneena.");
    await confirm.getByRole("button", { name: "Kirjaudu ulos" }).click();
    await expect(card.getByTestId("other-sessions-count")).toHaveText("Olet kirjautuneena vain tällä laitteella.");

    const remaining = await sessionIds(db, isolatedUser.id);
    expect(remaining).toHaveLength(1);
    expect(remaining).not.toContain(other);

    // This device is still signed in
    await isolatedPage.reload();
    await expect(card).toBeVisible();

    const [audit] = await db.select().from(table.auditLog).where(eq(table.auditLog.targetId, isolatedUser.id));
    expect(audit).toMatchObject({
      action: "auth.sign_out_other_devices",
      metadata: { reason: "requested", sessions: 1 },
    });
  });

  test("the old settings pages lead to their section of the account page", async ({ isolatedPage }) => {
    // Links in sent emails and bookmarks point to the old pages
    for (const section of ["emails", "passkeys"]) {
      await isolatedPage.goto(`/fi/settings/${section}`);
      await expect(isolatedPage).toHaveURL(new RegExp(`/fi/settings/account#${section}$`));
      await expect(isolatedPage.locator(`#${section}`)).toBeVisible();
    }
    // The apps section only shows where apps are set up, but the old page still leads here
    await isolatedPage.goto("/en/settings/applications");
    await expect(isolatedPage).toHaveURL(/\/en\/settings\/account#applications$/);
    // Where to continue after adding an email is kept
    await isolatedPage.goto("/fi/settings/emails?next=%2Ffi%2Fnew");
    await expect(isolatedPage).toHaveURL(/\/fi\/settings\/account\?next=%2Ffi%2Fnew#emails$/);
  });

  test("removing a verified email signs out every other session", async ({ isolatedPage, isolatedUser, db }) => {
    const email = `test-remove-${crypto.randomUUID()}@example.com`;
    await db.insert(table.secondaryEmail).values({
      id: crypto.randomUUID(),
      userId: isolatedUser.id,
      email,
      domain: "example.com",
      verifiedAt: new Date(),
    });
    const other = await createOtherSession(db, isolatedUser.id);

    try {
      await isolatedPage.goto(route("/[locale=locale]/settings/account", { locale: "fi" }));
      const row = isolatedPage.getByTestId(`email-row-${email}`);
      await row.getByTestId("email-actions-menu").click();
      await isolatedPage.getByRole("menuitem", { name: /poista sähköposti/i }).click();
      const confirm = isolatedPage.getByRole("alertdialog");
      await expect(confirm).toContainText(
        `${email} poistetaan tililtäsi, ja samalla kirjaudut ulos muilta laitteilta.`,
      );
      await confirm.getByRole("button", { name: "Poista" }).click();
      await expect(row).toBeHidden();

      const remaining = await sessionIds(db, isolatedUser.id);
      expect(remaining).toHaveLength(1);
      expect(remaining).not.toContain(other);

      const [audit] = await db.select().from(table.auditLog).where(eq(table.auditLog.targetId, isolatedUser.id));
      expect(audit).toMatchObject({
        action: "auth.sign_out_other_devices",
        metadata: { reason: "email_removed", email, sessions: 1 },
      });
    } finally {
      await db.delete(table.secondaryEmail).where(eq(table.secondaryEmail.userId, isolatedUser.id));
    }
  });

  test("removing an unverified email keeps other sessions", async ({ isolatedPage, isolatedUser, db }) => {
    const email = `test-unverified-${crypto.randomUUID()}@example.com`;
    await db.insert(table.secondaryEmail).values({
      id: crypto.randomUUID(),
      userId: isolatedUser.id,
      email,
      domain: "example.com",
    });
    const other = await createOtherSession(db, isolatedUser.id);

    try {
      await isolatedPage.goto(route("/[locale=locale]/settings/account", { locale: "fi" }));
      const row = isolatedPage.getByTestId(`email-row-${email}`);
      await row.getByTestId("email-actions-menu").click();
      await isolatedPage.getByRole("menuitem", { name: /poista sähköposti/i }).click();
      const confirm = isolatedPage.getByRole("alertdialog");
      await expect(confirm).not.toContainText("kirjaudut ulos");
      await confirm.getByRole("button", { name: "Poista" }).click();
      await expect(row).toBeHidden();

      expect(await sessionIds(db, isolatedUser.id)).toContain(other);
    } finally {
      await db.delete(table.secondaryEmail).where(eq(table.secondaryEmail.userId, isolatedUser.id));
    }
  });
});
