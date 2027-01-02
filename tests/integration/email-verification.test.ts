import assert from "node:assert";
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { and, eq } from "drizzle-orm";
import { createTestDatabase, stopTestDatabase, type TestDatabase } from "../utils/db";
import { cookieJar, fakeRequestEvent } from "../utils/request-event";
import * as table from "#lib/server/db/schema.js";

// Codes are read from the database; nothing is sent
vi.mock("#lib/server/emails/index.js", () => ({ sendMemberEmail: vi.fn(async () => {}) }));

type EmailVerification = typeof import("#lib/server/auth/email-verification.js");
type Sessions = typeof import("#lib/server/auth/session.js");

const DAY = 24 * 60 * 60 * 1000;

describe("email verification and switching to the address's account", () => {
  let testDb: TestDatabase;
  let verification: EmailVerification;
  let sessions: Sessions;

  beforeAll(async () => {
    testDb = await createTestDatabase();
    // The app's own DB client connects on import, so point it at the test database first
    const { env } = await import("#lib/server/env.js");
    Object.assign(env, { DATABASE_URL: testDb.connectionUri });
    verification = await import("#lib/server/auth/email-verification.js");
    sessions = await import("#lib/server/auth/session.js");
  });

  afterAll(async () => {
    if (testDb) await stopTestDatabase(testDb);
  });

  const address = (prefix: string, domain = "aalto.fi") => `${prefix}-${crypto.randomUUID()}@${domain}`;

  async function createUser(values: Partial<table.User> = {}) {
    const [user] = await testDb.db
      .insert(table.user)
      .values({ id: crypto.randomUUID(), email: address("user", "example.com"), ...values })
      .returning();
    assert(user);
    return user;
  }

  /** A user signed in in a "browser": an event whose cookie jar is kept between calls */
  async function signedIn(values: Partial<table.User> = {}) {
    const user = await createUser(values);
    const session = await sessions.createSession(sessions.generateSessionToken(), user.id);
    const jar = cookieJar();
    const event = () => fakeRequestEvent({ locals: { user, session }, cookies: jar }).event;
    return { user, session, jar, event };
  }

  async function otpFor(email: string) {
    const rows = await testDb.db.select().from(table.emailOTP).where(eq(table.emailOTP.email, email));
    assert(rows.length <= 1, "Use the browser's cookie when multiple codes are pending");
    return rows[0];
  }

  async function browserOTP(jar: ReturnType<typeof cookieJar>) {
    const id = jar.values.get("email_otp");
    assert(id, "Missing code cookie");
    const [otp] = await testDb.db.select().from(table.emailOTP).where(eq(table.emailOTP.id, id));
    assert(otp, "Missing code for this browser");
    return otp;
  }

  async function codeFor(email: string) {
    const otp = await otpFor(email);
    assert(otp, `no code for ${email}`);
    return otp.code;
  }

  async function userExists(id: string) {
    const rows = await testDb.db.select({ id: table.user.id }).from(table.user).where(eq(table.user.id, id));
    return rows.length > 0;
  }

  /** The current user enters the address; another account already owns it */
  async function conflictSetup(currentValues: Partial<table.User> = {}) {
    const email = address("owned");
    const owner = await createUser({ email });
    const current = await signedIn(currentValues);
    await verification.startSecondaryEmailVerification(current.event(), current.user.id, email);
    return { email, owner, current };
  }

  async function addMembership(userId: string) {
    const typeId = crypto.randomUUID();
    const membershipId = crypto.randomUUID();
    await testDb.db.insert(table.membershipType).values({ id: typeId, name: { fi: "Jäsen", en: "Member" } });
    await testDb.db.insert(table.membership).values({
      id: membershipId,
      membershipTypeId: typeId,
      startTime: new Date("2024-08-01"),
      endTime: new Date("2025-07-31"),
    });
    const memberId = crypto.randomUUID();
    await testDb.db.insert(table.member).values({ id: memberId, userId, membershipId, status: "resigned" });
    return memberId;
  }

  describe("confirmSecondaryEmail", () => {
    it("verifies the address, with the aalto.fi expiry, and uses up the code", async () => {
      const email = address("verify");
      const { user, jar, event } = await signedIn();
      await verification.startSecondaryEmailVerification(event(), user.id, email);
      expect(jar.values.has("email_otp")).toBe(true);

      const result = await verification.confirmSecondaryEmail(event(), user.id, await codeFor(email));

      assert(result.status === "verified");
      expect(result.email).toBe(email);
      const months = ((result.expiresAt?.getTime() ?? 0) - Date.now()) / (30 * DAY);
      expect(months).toBeGreaterThan(5.8);
      expect(months).toBeLessThan(6.2);
      const [row] = await testDb.db.select().from(table.secondaryEmail).where(eq(table.secondaryEmail.email, email));
      expect(row).toMatchObject({ userId: user.id });
      expect(row?.verifiedAt).toBeInstanceOf(Date);
      expect(await otpFor(email)).toBeUndefined();
      expect(jar.values.has("email_otp")).toBe(false);
    });

    it("accepts the code in lower case", async () => {
      const email = address("lowercase");
      const { user, event } = await signedIn();
      await verification.startSecondaryEmailVerification(event(), user.id, email);
      const code = (await codeFor(email)).toLowerCase();
      await expect(verification.confirmSecondaryEmail(event(), user.id, code)).resolves.toMatchObject({
        status: "verified",
      });
    });

    it("rejects a wrong code and leaves the address unverified", async () => {
      const email = address("wrong");
      const { user, event } = await signedIn();
      await verification.startSecondaryEmailVerification(event(), user.id, email);

      await expect(verification.confirmSecondaryEmail(event(), user.id, "ZZZZZZZZ")).resolves.toEqual({
        status: "invalid",
      });
      const [row] = await testDb.db.select().from(table.secondaryEmail).where(eq(table.secondaryEmail.email, email));
      expect(row?.verifiedAt).toBeNull();
      expect(await otpFor(email)).toBeDefined();
    });

    it("reports another account's address only after the code, removes the claim and keeps the code", async () => {
      const { email, current } = await conflictSetup();
      // Adding it looked the same as for an unused address
      const claims = () =>
        testDb.db
          .select()
          .from(table.secondaryEmail)
          .where(and(eq(table.secondaryEmail.userId, current.user.id), eq(table.secondaryEmail.email, email)));
      expect(await claims()).toHaveLength(1);

      const code = await codeFor(email);
      const result = await verification.confirmSecondaryEmail(current.event(), current.user.id, code);

      expect(result).toEqual({ status: "conflict", email, merge: true });
      expect(await claims()).toHaveLength(0);
      expect(await otpFor(email)).toMatchObject({ code });
      // Entering it again, e.g. with the new code after it expired on the conflict screen, still says conflict
      await expect(verification.confirmSecondaryEmail(current.event(), current.user.id, code)).resolves.toEqual({
        status: "conflict",
        email,
        merge: true,
      });
    });

    it("sends a new code when the code has expired", async () => {
      const email = address("expired");
      const { user, jar, event } = await signedIn();
      await verification.startSecondaryEmailVerification(event(), user.id, email);
      const old = await otpFor(email);
      assert(old);
      await testDb.db
        .update(table.emailOTP)
        .set({ expiresAt: new Date(Date.now() - 1000) })
        .where(eq(table.emailOTP.id, old.id));

      await expect(verification.confirmSecondaryEmail(event(), user.id, old.code)).resolves.toEqual({
        status: "expired_resent",
      });

      const fresh = await otpFor(email);
      assert(fresh);
      expect(fresh.id).not.toBe(old.id);
      expect(fresh.expiresAt.getTime()).toBeGreaterThan(Date.now());
      expect(jar.values.get("email_otp")).toBe(fresh.id);
      await expect(verification.confirmSecondaryEmail(event(), user.id, fresh.code)).resolves.toMatchObject({
        status: "verified",
      });
    });

    it("asks to start over when the code's cookie is gone, and a new code then works", async () => {
      const email = address("no-cookie");
      const { user, jar, event } = await signedIn();
      await verification.startSecondaryEmailVerification(event(), user.id, email);
      jar.values.delete("email_otp");

      await expect(verification.confirmSecondaryEmail(event(), user.id, "ZZZZZZZZ")).resolves.toEqual({
        status: "expired_missing",
      });

      await verification.startSecondaryEmailVerification(event(), user.id, email);
      const { code } = await browserOTP(jar);
      await expect(verification.confirmSecondaryEmail(event(), user.id, code)).resolves.toMatchObject({
        status: "verified",
      });
    });

    async function startInTwoBrowsers() {
      const email = address("pending");
      const user = await createUser();
      const first = fakeRequestEvent({ locals: { user } });
      const second = fakeRequestEvent({ locals: { user } });
      await verification.startSecondaryEmailVerification(first.event, user.id, email);
      await verification.startSecondaryEmailVerification(second.event, user.id, email);
      return { user, first, second };
    }

    it("accepts each browser's pending code for the same address", async () => {
      const { user, first, second } = await startInTwoBrowsers();
      for (const browser of [first, second]) {
        const { code } = await browserOTP(browser.jar);
        await expect(verification.confirmSecondaryEmail(browser.event, user.id, code)).resolves.toMatchObject({
          status: "verified",
        });
      }
    });

    it("limits expired-code resends to three per address across browsers", async () => {
      const { user, first, second } = await startInTwoBrowsers();

      async function submitExpiredCode(browser: typeof first) {
        const otp = await browserOTP(browser.jar);
        await testDb.db
          .update(table.emailOTP)
          .set({ expiresAt: new Date(0) })
          .where(eq(table.emailOTP.id, otp.id));
        return verification.confirmSecondaryEmail(browser.event, user.id, otp.code);
      }

      for (let i = 0; i < 3; i++) {
        await expect(submitExpiredCode(first)).resolves.toEqual({ status: "expired_resent" });
      }
      await expect(submitExpiredCode(second)).resolves.toEqual({ status: "rate_limited" });
    });

    it("stops checking codes across browsers after 5 wrong ones for the address", async () => {
      const { user, first, second } = await startInTwoBrowsers();

      for (let i = 0; i < 5; i++) {
        await expect(verification.confirmSecondaryEmail(first.event, user.id, "wrong")).resolves.toEqual({
          status: "invalid",
        });
      }
      const { code } = await browserOTP(second.jar);
      await expect(verification.confirmSecondaryEmail(second.event, user.id, code)).resolves.toEqual({
        status: "rate_limited",
      });
    });
  });

  // Whether the account being left would be deleted (merged), as the prompt says before switching
  describe("which accounts are empty", () => {
    const keeps: { name: string; add: (userId: string) => Promise<unknown> }[] = [
      { name: "a membership", add: (userId) => addMembership(userId) },
      {
        name: "a passkey",
        add: (userId) => testDb.db.insert(table.passkey).values({ id: crypto.randomUUID(), userId, publicKey: "key" }),
      },
      {
        name: "a verified secondary email",
        add: (userId) =>
          testDb.db.insert(table.secondaryEmail).values({
            id: crypto.randomUUID(),
            userId,
            email: address("verified", "example.com"),
            domain: "example.com",
            verifiedAt: new Date(),
          }),
      },
      {
        name: "meeting attendance",
        add: async (userId) => {
          const meetingId = crypto.randomUUID();
          await testDb.db.insert(table.meeting).values({ id: meetingId, title: "Kokous" });
          await testDb.db
            .insert(table.meetingAttendee)
            .values({ id: crypto.randomUUID(), meetingId, userId, displayName: "Test" });
        },
      },
      {
        name: "an app consent",
        add: async (userId) => {
          const clientId = await createOidcClient();
          await testDb.db.insert(table.oidcConsent).values({ id: crypto.randomUUID(), userId, clientId });
        },
      },
      {
        name: "an app sign-in",
        add: (userId) =>
          testDb.db.insert(table.oidcEntity).values({ id: crypto.randomUUID(), kind: "Session", userId, payload: {} }),
      },
      {
        name: "an admin role",
        add: (userId) => testDb.db.update(table.user).set({ adminRole: "admin" }).where(eq(table.user.id, userId)),
      },
    ];

    async function createOidcClient() {
      const clientId = `client-${crypto.randomUUID()}`;
      await testDb.db.insert(table.oidcClient).values({
        clientId,
        name: clientId,
        clientSecret: "hash",
        redirectUris: ["https://app.example.com/callback"],
        scopes: ["openid"],
      });
      return clientId;
    }

    it("merges an account with nothing in it", async () => {
      const { email, current } = await conflictSetup();
      const result = await verification.confirmSecondaryEmail(current.event(), current.user.id, await codeFor(email));
      expect(result).toMatchObject({ status: "conflict", merge: true });
    });

    it.for(keeps)("keeps an account with $name", async ({ add }) => {
      const { email, current } = await conflictSetup();
      await add(current.user.id);
      const result = await verification.confirmSecondaryEmail(current.event(), current.user.id, await codeFor(email));
      expect(result).toMatchObject({ status: "conflict", merge: false });
    });
  });

  describe("switchToEmailOwner", () => {
    async function confirmConflict(setup: Awaited<ReturnType<typeof conflictSetup>>) {
      const { email, current } = setup;
      const result = await verification.confirmSecondaryEmail(current.event(), current.user.id, await codeFor(email));
      assert(result.status === "conflict");
      return { ...setup, code: await codeFor(email), merge: result.merge };
    }

    it("merges an empty account into the owner: history, sign-in address and profile move, the account goes", async () => {
      const setup = await confirmConflict(
        await conflictSetup({
          firstNames: "Teemu",
          lastName: "Teekkari",
          homeMunicipality: "Espoo",
          preferredName: "Teme",
          preferredLanguage: "english",
          isAllowedEmails: true,
        }),
      );
      const { email, owner, current, code } = setup;
      await testDb.db.insert(table.auditLog).values({
        id: crypto.randomUUID(),
        userId: current.user.id,
        action: "user.update_profile",
      });

      await expect(verification.switchToEmailOwner(current.event(), code, true)).resolves.toEqual({
        status: "switched",
      });

      expect(await userExists(current.user.id)).toBe(false);
      // The address the empty account signed in with now leads to the owner, verified from when it signed in
      const [moved] = await testDb.db
        .select()
        .from(table.secondaryEmail)
        .where(eq(table.secondaryEmail.email, current.user.email));
      expect(moved).toMatchObject({ userId: owner.id, expiresAt: null, verifiedAt: current.session.createdAt });
      // The profile filled in on the removed account carries over to the empty owner
      const [merged] = await testDb.db.select().from(table.user).where(eq(table.user.id, owner.id));
      expect(merged).toMatchObject({
        firstNames: "Teemu",
        lastName: "Teekkari",
        homeMunicipality: "Espoo",
        preferredName: "Teme",
        preferredLanguage: "english",
        isAllowedEmails: true,
      });
      const audit = await testDb.db.select().from(table.auditLog).where(eq(table.auditLog.userId, owner.id));
      expect(audit.map((row) => row.action)).toEqual(
        expect.arrayContaining(["user.update_profile", "auth.account_switch"]),
      );
      expect(audit.find((row) => row.action === "auth.account_switch")?.metadata).toEqual({
        fromUserId: current.user.id,
        fromEmail: current.user.email,
        verifiedEmail: email,
        deletedFromAccount: true,
      });
      // Signed in to the owner, with the code used up
      const token = current.jar.values.get("auth-session");
      assert(token);
      expect((await sessions.validateSessionToken(token)).user?.id).toBe(owner.id);
      expect(await otpFor(email)).toBeUndefined();
      expect(JSON.parse(current.jar.values.get("account_switch") ?? "{}")).toMatchObject({ moved: true });
    });

    it.for(["current", "owner"] as const)(
      "switches without moving credentials when the %s account has a group assignment",
      async (side) => {
        const setup = await conflictSetup();
        const { current, owner, code, merge } = await confirmConflict(setup);
        expect(merge).toBe(true);

        // A new assignment between the prompt and the switch invalidates the original choice.
        const userId = side === "current" ? current.user.id : owner.id;
        const groupId = crypto.randomUUID();
        await testDb.db.insert(table.userGroup).values({ id: groupId, slug: groupId, displayName: "Example" });
        await testDb.db.insert(table.groupAssignment).values({ id: crypto.randomUUID(), userId, groupId });
        await expect(verification.switchToEmailOwner(current.event(), code, true)).resolves.toEqual({
          status: "changed",
          merge: false,
        });
        expect((await confirmConflict(setup)).merge).toBe(false);
        await expect(verification.switchToEmailOwner(current.event(), code, false)).resolves.toEqual({
          status: "switched",
        });
        expect(await userExists(current.user.id)).toBe(true);
        expect(await testDb.db.query.groupAssignment.findFirst({ where: { groupId } })).toMatchObject({ userId });
        expect(
          await testDb.db.query.secondaryEmail.findFirst({ where: { email: current.user.email } }),
        ).toBeUndefined();
        const token = current.jar.values.get("auth-session");
        assert(token);
        expect((await sessions.validateSessionToken(token)).user?.id).toBe(owner.id);
      },
    );

    it("keeps the owner's own profile", async () => {
      const email = address("owned");
      const owner = await createUser({ email, firstNames: "Owner", preferredLanguage: "finnish" });
      const current = await signedIn({ firstNames: "Current", preferredLanguage: "english" });
      await verification.startSecondaryEmailVerification(current.event(), current.user.id, email);
      const { code } = await confirmConflict({ email, owner, current });

      await verification.switchToEmailOwner(current.event(), code, true);

      const [kept] = await testDb.db.select().from(table.user).where(eq(table.user.id, owner.id));
      expect(kept).toMatchObject({ firstNames: "Owner", preferredLanguage: "finnish" });
    });

    it("keeps an account that isn't empty and only signs this browser in to the owner", async () => {
      const setup = await conflictSetup();
      await addMembership(setup.current.user.id);
      const otherDevice = await sessions.createSession(sessions.generateSessionToken(), setup.current.user.id);
      const { owner, current, code, merge } = await confirmConflict(setup);
      expect(merge).toBe(false);

      await expect(verification.switchToEmailOwner(current.event(), code, false)).resolves.toEqual({
        status: "switched",
      });

      expect(await userExists(current.user.id)).toBe(true);
      const left = await testDb.db
        .select({ id: table.session.id })
        .from(table.session)
        .where(eq(table.session.userId, current.user.id));
      expect(left.map((row) => row.id)).toEqual([otherDevice.id]);
      const token = current.jar.values.get("auth-session");
      assert(token);
      expect((await sessions.validateSessionToken(token)).user?.id).toBe(owner.id);
      expect(JSON.parse(current.jar.values.get("account_switch") ?? "{}")).toMatchObject({ moved: false });
    });

    it("changes nothing if the account became empty after the prompt said it stays separate", async () => {
      const setup = await conflictSetup();
      const memberId = await addMembership(setup.current.user.id);
      const { current, code, merge } = await confirmConflict(setup);
      expect(merge).toBe(false);

      // E.g. removed in another tab while the prompt is open
      await testDb.db.delete(table.member).where(eq(table.member.id, memberId));
      await expect(verification.switchToEmailOwner(current.event(), code, false)).resolves.toEqual({
        status: "changed",
        merge: true,
      });
      expect(await userExists(current.user.id)).toBe(true);
      expect(await otpFor(setup.email)).toMatchObject({ code });

      // The same code works for what the prompt says now
      await expect(verification.switchToEmailOwner(current.event(), code, true)).resolves.toEqual({
        status: "switched",
      });
      expect(await userExists(current.user.id)).toBe(false);
    });

    it("changes nothing if the account stopped being empty after the prompt said it merges", async () => {
      const setup = await confirmConflict(await conflictSetup());
      expect(setup.merge).toBe(true);
      await addMembership(setup.current.user.id);

      await expect(verification.switchToEmailOwner(setup.current.event(), setup.code, true)).resolves.toEqual({
        status: "changed",
        merge: false,
      });
      expect(await userExists(setup.current.user.id)).toBe(true);
    });

    it("lets 4 wrong codes before the right one still switch", async () => {
      const { email, current } = await conflictSetup();
      for (let i = 0; i < 4; i++) {
        await expect(verification.confirmSecondaryEmail(current.event(), current.user.id, "ZZZZZZZZ")).resolves.toEqual(
          { status: "invalid" },
        );
      }
      const code = await codeFor(email);
      await expect(verification.confirmSecondaryEmail(current.event(), current.user.id, code)).resolves.toMatchObject({
        status: "conflict",
      });
      await expect(verification.switchToEmailOwner(current.event(), code, true)).resolves.toEqual({
        status: "switched",
      });
    });

    it("rejects a wrong code", async () => {
      const { current } = await confirmConflict(await conflictSetup());
      await expect(verification.switchToEmailOwner(current.event(), "ZZZZZZZZ", true)).resolves.toEqual({
        status: "invalid",
      });
      expect(await userExists(current.user.id)).toBe(true);
    });

    it("renews the owner's expired aalto.fi address", async () => {
      const email = address("expired-owned");
      const owner = await createUser();
      const yearAgo = new Date(Date.now() - 365 * DAY);
      await testDb.db.insert(table.secondaryEmail).values({
        id: crypto.randomUUID(),
        userId: owner.id,
        email,
        domain: "aalto.fi",
        verifiedAt: yearAgo,
        expiresAt: new Date(yearAgo.getTime() + 180 * DAY),
      });
      const current = await signedIn();
      await verification.startSecondaryEmailVerification(current.event(), current.user.id, email);
      const { code } = await confirmConflict({ email, owner, current });

      const before = Date.now();
      await expect(verification.switchToEmailOwner(current.event(), code, true)).resolves.toEqual({
        status: "switched",
      });

      const [renewed] = await testDb.db
        .select()
        .from(table.secondaryEmail)
        .where(eq(table.secondaryEmail.email, email));
      expect(renewed?.verifiedAt?.getTime()).toBeGreaterThanOrEqual(before - 1000);
      expect(renewed?.expiresAt?.getTime()).toBeGreaterThan(Date.now() + 150 * DAY);
    });

    it("sends a new code if it expired on the conflict screen, and the new one switches", async () => {
      const { email, current, code } = await confirmConflict(await conflictSetup());
      await testDb.db
        .update(table.emailOTP)
        .set({ expiresAt: new Date(Date.now() - 1000) })
        .where(eq(table.emailOTP.email, email));

      await expect(verification.switchToEmailOwner(current.event(), code, true)).resolves.toEqual({
        status: "expired_resent",
      });

      // The client asks for the new code, which is checked as a conflict again before switching
      const fresh = await codeFor(email);
      expect(fresh).not.toBe(code);
      await expect(verification.confirmSecondaryEmail(current.event(), current.user.id, fresh)).resolves.toMatchObject({
        status: "conflict",
        merge: true,
      });
      await expect(verification.switchToEmailOwner(current.event(), fresh, true)).resolves.toEqual({
        status: "switched",
      });
    });

    it("asks to start over if the code's cookie is gone", async () => {
      const { current, code } = await confirmConflict(await conflictSetup());
      current.jar.values.delete("email_otp");

      await expect(verification.switchToEmailOwner(current.event(), code, true)).resolves.toEqual({
        status: "expired_missing",
      });
      expect(await userExists(current.user.id)).toBe(true);
    });

    it("switches only once when the same code is used twice at the same time", async () => {
      const { current, code } = await confirmConflict(await conflictSetup());
      const results = await Promise.all([
        verification.switchToEmailOwner(current.event(), code, true),
        verification.switchToEmailOwner(current.event(), code, true),
      ]);
      expect(results.filter((result) => result.status === "switched")).toHaveLength(1);
    });
  });
});
