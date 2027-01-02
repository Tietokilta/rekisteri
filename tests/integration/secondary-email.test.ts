import assert from "node:assert";
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { eq } from "drizzle-orm";
import { createTestDatabase, stopTestDatabase, type TestDatabase } from "../utils/db";
import { fakeRequestEvent } from "../utils/request-event";
import * as table from "#lib/server/db/schema.js";

type SecondaryEmails = typeof import("#lib/server/auth/secondary-email.js");
type EmailOtps = typeof import("#lib/server/auth/email.js");
type Sessions = typeof import("#lib/server/auth/session.js");

const DAY = 24 * 60 * 60 * 1000;

describe("secondary emails", () => {
  let testDb: TestDatabase;
  let secondary: SecondaryEmails;
  let otps: EmailOtps;
  let sessions: Sessions;

  beforeAll(async () => {
    testDb = await createTestDatabase();
    // The app's own DB client connects on import, so point it at the test database first
    const { env } = await import("#lib/server/env.js");
    Object.assign(env, { DATABASE_URL: testDb.connectionUri });
    secondary = await import("#lib/server/auth/secondary-email.js");
    otps = await import("#lib/server/auth/email.js");
    sessions = await import("#lib/server/auth/session.js");
  });

  afterAll(async () => {
    if (testDb) await stopTestDatabase(testDb);
  });

  const address = (prefix: string, domain = "example.com") => `${prefix}-${crypto.randomUUID()}@${domain}`;

  async function createUser() {
    const [user] = await testDb.db
      .insert(table.user)
      .values({ id: crypto.randomUUID(), email: address("user") })
      .returning();
    assert(user);
    return user;
  }

  async function insertEmail(userId: string, email: string, values: Partial<table.SecondaryEmail> = {}) {
    const [row] = await testDb.db
      .insert(table.secondaryEmail)
      .values({ id: crypto.randomUUID(), userId, email, domain: email.split("@", 2)[1] ?? "", ...values })
      .returning();
    assert(row);
    return row;
  }

  const emailsOf = (userId: string) =>
    testDb.db.select().from(table.secondaryEmail).where(eq(table.secondaryEmail.userId, userId));

  describe("createEmailOTP", () => {
    it("keeps pending codes and removes only expired ones for the address", async () => {
      const email = address("otp");
      const first = await otps.createEmailOTP(email.toUpperCase());

      expect(first.email).toBe(email);
      expect(first.code).toMatch(/^[A-Z2-7]{8}$/);
      const minutes = (first.expiresAt.getTime() - Date.now()) / 60_000;
      expect(minutes).toBeGreaterThan(9.5);
      expect(minutes).toBeLessThanOrEqual(10);

      await testDb.db.insert(table.emailOTP).values({ ...first, id: crypto.randomUUID(), expiresAt: new Date(0) });
      const second = await otps.createEmailOTP(email.toUpperCase());
      const rows = await testDb.db.select().from(table.emailOTP).where(eq(table.emailOTP.email, email));
      expect(rows).toHaveLength(2);
      expect(rows).toEqual(expect.arrayContaining([first, second]));
      expect(second.id).not.toBe(first.id);
    });
  });

  describe("createSecondaryEmail", () => {
    it("adds an unverified address", async () => {
      const user = await createUser();
      const email = address("add");
      const row = await secondary.createSecondaryEmail(user.id, email.toUpperCase());
      expect(row).toMatchObject({ userId: user.id, email, domain: "example.com", verifiedAt: null });
    });

    it("returns the existing row when the address is added again, keeping an unverified one from cleanup", async () => {
      const user = await createUser();
      const old = new Date(Date.now() - 12 * 60 * 60 * 1000);
      const pending = await insertEmail(user.id, address("pending"), { createdAt: old, updatedAt: old });
      const verified = await insertEmail(user.id, address("verified"), { verifiedAt: old, updatedAt: old });

      await expect(secondary.createSecondaryEmail(user.id, pending.email)).resolves.toMatchObject({ id: pending.id });
      await expect(secondary.createSecondaryEmail(user.id, verified.email)).resolves.toMatchObject({
        id: verified.id,
        verifiedAt: old,
      });

      const rows = await emailsOf(user.id);
      expect(rows).toHaveLength(2);
      expect(rows.find((row) => row.id === pending.id)?.updatedAt.getTime()).toBeGreaterThan(old.getTime());
      expect(rows.find((row) => row.id === verified.id)?.updatedAt).toEqual(old);
    });

    it("rejects the user's own primary email", async () => {
      const user = await createUser();
      await expect(secondary.createSecondaryEmail(user.id, user.email.toUpperCase())).rejects.toThrow(
        "This is already your primary email",
      );
      expect(await emailsOf(user.id)).toHaveLength(0);
    });

    it("allows at most 10 addresses", async () => {
      const user = await createUser();
      for (let i = 0; i < 10; i++) {
        await secondary.createSecondaryEmail(user.id, address(`limit${i}`));
      }
      await expect(secondary.createSecondaryEmail(user.id, address("limit10"))).rejects.toThrow(
        "Maximum 10 secondary emails allowed",
      );
    });
  });

  describe("changePrimaryEmail", () => {
    async function signedInEvent(user: table.User) {
      const session = await sessions.createSession(sessions.generateSessionToken(), user.id);
      return fakeRequestEvent({ locals: { user, session } }).event;
    }

    it("swaps the primary email with a verified secondary one, keeping the old one as verified", async () => {
      const user = await createUser();
      const promoted = await insertEmail(user.id, address("promoted"), { verifiedAt: new Date() });

      await expect(secondary.changePrimaryEmail(promoted.id, user.id, await signedInEvent(user))).resolves.toBe(true);

      const [updated] = await testDb.db.select().from(table.user).where(eq(table.user.id, user.id));
      expect(updated?.email).toBe(promoted.email);
      const rows = await emailsOf(user.id);
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ email: user.email, expiresAt: null });
      expect(rows[0]?.verifiedAt).toBeInstanceOf(Date);
      const audit = await testDb.db.select().from(table.auditLog).where(eq(table.auditLog.userId, user.id));
      expect(audit.map((row) => row.action)).toEqual(["user.change_primary_email"]);
    });

    it.for([
      ["unverified", {}],
      ["expired", { verifiedAt: new Date(Date.now() - 300 * DAY), expiresAt: new Date(Date.now() - DAY) }],
    ] as const)("refuses an %s address", async ([, values]) => {
      const user = await createUser();
      const email = await insertEmail(user.id, address("refused", "aalto.fi"), values);

      await expect(secondary.changePrimaryEmail(email.id, user.id, await signedInEvent(user))).resolves.toBe(false);
      const [unchanged] = await testDb.db.select().from(table.user).where(eq(table.user.id, user.id));
      expect(unchanged?.email).toBe(user.email);
    });

    it("refuses another user's address", async () => {
      const user = await createUser();
      const other = await createUser();
      const email = await insertEmail(other.id, address("others"), { verifiedAt: new Date() });

      await expect(secondary.changePrimaryEmail(email.id, user.id, await signedInEvent(user))).resolves.toBe(false);
    });
  });

  describe("deleteSecondaryEmail", () => {
    async function sessionsOf(userId: string) {
      const kept = await sessions.createSession(sessions.generateSessionToken(), userId);
      const other = await sessions.createSession(sessions.generateSessionToken(), userId);
      const expired = await sessions.createSession(sessions.generateSessionToken(), userId);
      await testDb.db
        .update(table.session)
        .set({ expiresAt: new Date(Date.now() - 1000) })
        .where(eq(table.session.id, expired.id));
      const remaining = async () =>
        (await testDb.db.select({ id: table.session.id }).from(table.session).where(eq(table.session.userId, userId)))
          .map((row) => row.id)
          .toSorted();
      return { kept, other, expired, remaining };
    }

    it("removing a verified address ends the other sessions, counting only ones that could still sign in", async () => {
      const user = await createUser();
      const email = await insertEmail(user.id, address("verified"), { verifiedAt: new Date() });
      const { kept, remaining } = await sessionsOf(user.id);

      const result = await secondary.deleteSecondaryEmail(email.id, user.id, kept.id);

      expect(result).toMatchObject({ email: { id: email.id }, sessionsEnded: 1 });
      expect(await remaining()).toEqual([kept.id]);
      expect(await emailsOf(user.id)).toHaveLength(0);
    });

    it("removing an unverified address keeps the other sessions", async () => {
      const user = await createUser();
      const email = await insertEmail(user.id, address("unverified"));
      const { kept, other, expired, remaining } = await sessionsOf(user.id);

      const result = await secondary.deleteSecondaryEmail(email.id, user.id, kept.id);

      expect(result).toMatchObject({ email: { id: email.id }, sessionsEnded: null });
      expect(await remaining()).toEqual([kept.id, other.id, expired.id].toSorted());
      expect(await emailsOf(user.id)).toHaveLength(0);
    });

    it("doesn't remove another user's address", async () => {
      const user = await createUser();
      const other = await createUser();
      const email = await insertEmail(other.id, address("others"), { verifiedAt: new Date() });
      const { kept } = await sessionsOf(user.id);

      await expect(secondary.deleteSecondaryEmail(email.id, user.id, kept.id)).resolves.toBeNull();
      expect(await emailsOf(other.id)).toHaveLength(1);
    });
  });

  describe("findOrCreateUserForEmail", () => {
    it("signs in to the account with the address as its primary or verified secondary email", async () => {
      const user = await createUser();
      const verified = await insertEmail(user.id, address("verified"), { verifiedAt: new Date() });

      await expect(secondary.findOrCreateUserForEmail(user.email)).resolves.toBe(user.id);
      await expect(secondary.findOrCreateUserForEmail(verified.email.toUpperCase())).resolves.toBe(user.id);
    });

    it("doesn't sign in to an account that only claimed the address, and removes the claim", async () => {
      const attacker = await createUser();
      const email = address("victim");
      await insertEmail(attacker.id, email);

      const userId = await secondary.findOrCreateUserForEmail(email);

      expect(userId).not.toBe(attacker.id);
      const [created] = await testDb.db.select().from(table.user).where(eq(table.user.id, userId));
      expect(created?.email).toBe(email);
      expect(await testDb.db.select().from(table.secondaryEmail).where(eq(table.secondaryEmail.email, email))).toEqual(
        [],
      );
    });

    it("creates one account when the same new address signs in twice at once", async () => {
      const email = address("concurrent");
      const [first, second] = await Promise.all([
        secondary.findOrCreateUserForEmail(email),
        secondary.findOrCreateUserForEmail(email),
      ]);
      expect(first).toBe(second);
    });
  });
});
