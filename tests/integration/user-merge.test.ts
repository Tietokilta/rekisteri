import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { eq, inArray, is } from "drizzle-orm";
import { getTableConfig, PgTable } from "drizzle-orm/pg-core";
import { createTestDatabase, stopTestDatabase, type TestDatabase } from "../utils/db";
import * as table from "#lib/server/db/schema.js";
import { mergeUsers, mergeUserColumns, USER_REFERENCE_RULES, UserMergeBlockedError } from "#lib/server/user-merge.js";

/** Every column in the schema with a foreign key to user.id, found from the schema itself */
function columnsReferencingUser() {
  return (Object.values(table) as unknown[])
    .filter((value): value is PgTable => is(value, PgTable))
    .flatMap((t) =>
      getTableConfig(t)
        .foreignKeys.map((fk) => fk.reference())
        .filter((reference) => reference.foreignTable === table.user)
        .flatMap((reference) => reference.columns)
        .map((column) => ({ column, label: `${getTableConfig(t).name}.${column.name}` })),
    );
}

describe("user merge rules", () => {
  it("has a merge rule for every column that references user.id", () => {
    const references = columnsReferencingUser();
    const ruled = USER_REFERENCE_RULES.map((rule) => rule.column);
    expect(references.filter(({ column }) => !ruled.includes(column)).map(({ label }) => label)).toEqual([]);
    // Each rule points at a real reference, once
    expect(new Set(ruled).size).toBe(ruled.length);
    expect(ruled.filter((column) => !references.some((reference) => reference.column === column))).toEqual([]);
  });

  it("merges profile columns", () => {
    const base = {
      adminRole: "none",
      firstNames: null,
      lastName: null,
      preferredName: null,
      homeMunicipality: null,
      preferredLanguage: "unspecified",
      isAllowedEmails: false,
      stripeCustomerId: null,
      qrToken: null,
      lastActiveAt: null,
      createdAt: new Date("2025-01-01"),
      updatedAt: new Date("2025-01-01"),
    } satisfies Partial<table.User>;
    const primary: table.User = { ...base, id: "p", email: "p@example.com", firstNames: "Primary" };
    const secondary: table.User = {
      ...base,
      id: "s",
      email: "s@example.com",
      adminRole: "admin",
      firstNames: "Secondary",
      lastName: "Person",
      preferredLanguage: "english",
      isAllowedEmails: true,
      stripeCustomerId: "cus_secondary",
      lastActiveAt: new Date("2026-01-01"),
      createdAt: new Date("2024-01-01"),
    };
    const merged = mergeUserColumns(primary, secondary);
    expect(merged).toEqual({
      email: "p@example.com",
      adminRole: "none",
      firstNames: "Primary",
      lastName: "Person",
      preferredName: null,
      homeMunicipality: null,
      preferredLanguage: "english",
      isAllowedEmails: true,
      stripeCustomerId: "cus_secondary",
      qrToken: null,
      lastActiveAt: new Date("2026-01-01"),
      createdAt: new Date("2024-01-01"),
    });
    expect(mergeUserColumns({ ...primary, stripeCustomerId: "cus_primary" }, secondary).stripeCustomerId).toBe(
      "cus_primary",
    );
  });
});

describe("mergeUsers", () => {
  let testDb: TestDatabase;
  const actor = { userId: "merge-admin", ipAddress: "127.0.0.1" };

  beforeAll(async () => {
    testDb = await createTestDatabase();
    await testDb.db.insert(table.user).values({ id: actor.userId, email: "admin@example.com", adminRole: "admin" });
    await testDb.db.insert(table.oidcClient).values([
      { clientId: "wiki", clientSecret: "x", name: "Wiki" },
      { clientId: "forum", clientSecret: "x", name: "Forum" },
    ]);
    await testDb.db.insert(table.membershipType).values({ id: "regular", name: { fi: "Varsinainen", en: "Regular" } });
    await testDb.db.insert(table.membership).values({
      id: "regular-2026",
      membershipTypeId: "regular",
      startTime: new Date("2026-08-01"),
      endTime: new Date("2027-07-31"),
    });
  }, 120_000);

  afterAll(async () => {
    await stopTestDatabase(testDb);
  });

  async function createPair(name: string) {
    const primary = { id: `${name}-primary`, email: `${name}-primary@example.com` };
    const secondary = { id: `${name}-secondary`, email: `${name}-secondary@example.com` };
    await testDb.db.insert(table.user).values([
      { ...primary, firstNames: "Primary" },
      {
        ...secondary,
        lastName: "Secondary",
        isAllowedEmails: true,
        stripeCustomerId: `cus_${name}`,
        qrToken: `qr_${name}`,
      },
    ]);
    return { primary, secondary };
  }

  type Account = { id: string; email: string };
  function mergePair(primary: Account, secondary: Account, confirmedSecondary = secondary.email) {
    return mergeUsers(testDb.db, {
      primaryUserId: primary.id,
      secondaryUserId: secondary.id,
      confirmedEmails: { primary: primary.email, secondary: confirmedSecondary },
      actor,
    });
  }

  function consent(userId: string, clientId: string) {
    return testDb.db.insert(table.oidcConsent).values({ id: crypto.randomUUID(), userId, clientId });
  }

  async function mergeAuditFor(survivingUserId: string) {
    const [entry] = await testDb.db.select().from(table.auditLog).where(eq(table.auditLog.targetId, survivingUserId));
    return entry?.metadata as Record<string, unknown> & { moved: Record<string, string[]>; snapshot: unknown };
  }

  it.for(["primary", "secondary"] as const)(
    "blocks merging even archived group history on the %s account",
    async (side) => {
      const { db } = testDb;
      const pair = await createPair(`group-${side}`);
      const userId = pair[side].id;
      const groupId = crypto.randomUUID();
      await db
        .insert(table.userGroup)
        .values({ id: groupId, slug: groupId, displayName: "Example", archivedAt: new Date() });
      await db
        .insert(table.groupAssignment)
        .values({ id: crypto.randomUUID(), userId, groupId, endDate: "2020-12-31" });

      await expect(mergePair(pair.primary, pair.secondary)).rejects.toMatchObject({
        block: { kind: "group-assignments" },
      });
      expect(await db.query.groupAssignment.findFirst({ where: { groupId } })).toMatchObject({ userId });
      expect(
        await db
          .select()
          .from(table.user)
          .where(inArray(table.user.id, [pair.primary.id, pair.secondary.id])),
      ).toHaveLength(2);
    },
  );

  it("moves every reference to the primary account and records how to undo it", async () => {
    const { db } = testDb;
    const { primary, secondary } = await createPair("full");
    await db.insert(table.session).values([
      { id: "full-session", userId: secondary.id, expiresAt: new Date(Date.now() + 1e9) },
      { id: "full-session-primary", userId: primary.id, expiresAt: new Date(Date.now() + 1e9) },
    ]);
    await db.insert(table.passkey).values({ id: "full-passkey", userId: secondary.id, publicKey: "key" });
    await db
      .insert(table.member)
      .values({ id: "full-member", userId: secondary.id, membershipId: "regular-2026", status: "active" });
    await db.insert(table.auditLog).values({ id: "full-earlier-audit", userId: secondary.id, action: "auth.login" });
    // Both started verifying the same alias, and the primary has a pending row for the secondary's login email
    const pending = (id: string, userId: string, email: string, verifiedAt: Date | null = null) => ({
      id,
      userId,
      email,
      domain: "example.com",
      verifiedAt,
    });
    await db
      .insert(table.secondaryEmail)
      .values([
        pending("full-alias-primary", primary.id, "full-alias@example.com"),
        pending("full-alias-secondary", secondary.id, "full-alias@example.com", new Date()),
        pending("full-login-pending", primary.id, secondary.email),
        pending("full-other", secondary.id, "full-other@example.com"),
        pending("full-own-login", secondary.id, primary.email),
      ]);
    await db.insert(table.meeting).values({ id: "full-meeting", title: "Meeting", createdBy: secondary.id });
    await db.insert(table.meeting).values({ id: "full-meeting-2", title: "Other meeting" });
    await db.insert(table.meetingRecess).values({
      id: "full-recess",
      meetingId: "full-meeting",
      mode: "track_exits",
      startedAt: new Date(),
      startedBy: secondary.id,
      endedBy: secondary.id,
      cancelledBy: secondary.id,
    });
    await db.insert(table.meetingAttendee).values([
      { id: "full-attendee-primary", meetingId: "full-meeting", userId: primary.id, displayName: "P" },
      { id: "full-attendee-secondary", meetingId: "full-meeting", userId: secondary.id, displayName: "S" },
      { id: "full-attendee-unshared", meetingId: "full-meeting-2", userId: secondary.id, displayName: "S" },
    ]);
    await db.insert(table.meetingAttendanceEvent).values({
      id: "full-event",
      meetingId: "full-meeting",
      attendeeId: "full-attendee-secondary",
      actorId: secondary.id,
      direction: "in",
      source: "manual",
      effectiveAt: new Date(),
    });
    await db.insert(table.meetingAttendanceEventCorrection).values({
      id: "full-correction",
      eventId: "full-event",
      revision: 1,
      actorId: secondary.id,
      attendeeId: "full-attendee-secondary",
      direction: "in",
      effectiveAt: new Date(),
      voided: false,
      reason: "Fix",
    });

    const result = await mergePair(primary, secondary);
    expect(result).toEqual({ survivingUserId: primary.id, removedUserId: secondary.id });

    const merged = await db.query.user.findFirst({ where: { id: primary.id } });
    expect(merged).toMatchObject({
      email: primary.email,
      firstNames: "Primary",
      lastName: "Secondary",
      isAllowedEmails: true,
      stripeCustomerId: "cus_full",
    });
    expect(await db.query.user.findFirst({ where: { id: secondary.id } })).toBeUndefined();

    const [meeting] = await db.select().from(table.meeting).where(eq(table.meeting.id, "full-meeting"));
    expect(meeting?.createdBy).toBe(primary.id);
    const [recess] = await db.select().from(table.meetingRecess).where(eq(table.meetingRecess.id, "full-recess"));
    expect(recess).toMatchObject({ startedBy: primary.id, endedBy: primary.id, cancelledBy: primary.id });
    const [event] = await db
      .select()
      .from(table.meetingAttendanceEvent)
      .where(eq(table.meetingAttendanceEvent.id, "full-event"));
    expect(event).toMatchObject({ actorId: primary.id, attendeeId: "full-attendee-primary" });
    const [correction] = await db
      .select()
      .from(table.meetingAttendanceEventCorrection)
      .where(eq(table.meetingAttendanceEventCorrection.id, "full-correction"));
    expect(correction).toMatchObject({ actorId: primary.id, attendeeId: "full-attendee-primary" });
    const sessions = await db
      .select()
      .from(table.session)
      .where(inArray(table.session.id, ["full-session", "full-session-primary"]));
    expect(sessions).toEqual([]);
    const emails = await db.select().from(table.secondaryEmail).where(eq(table.secondaryEmail.userId, primary.id));
    expect(emails.map(({ id, email, verifiedAt }) => ({ id, email, verified: verifiedAt !== null }))).toEqual(
      expect.arrayContaining([
        { id: "full-alias-secondary", email: "full-alias@example.com", verified: true },
        { id: "full-other", email: "full-other@example.com", verified: false },
        { id: expect.any(String), email: secondary.email, verified: true },
      ]),
    );
    expect(emails).toHaveLength(3);

    const audit = await mergeAuditFor(primary.id);
    expect(audit.snapshot).not.toHaveProperty("removedUser.qrToken");
    // The survivor as it was before the merge (no last name yet), without its QR token
    expect(audit.snapshot).toMatchObject({
      survivingUserBefore: { id: primary.id, firstNames: "Primary", lastName: null },
    });
    expect(audit.snapshot).not.toHaveProperty("survivingUserBefore.qrToken");
    expect(audit.addedSecondaryEmailId).toBe(emails.find((email) => email.email === secondary.email)?.id);
    expect(await db.query.user.findFirst({ where: { id: primary.id } })).toMatchObject({ qrToken: "qr_full" });
    expect(audit).toMatchObject({
      survivingUserId: primary.id,
      removedUserId: secondary.id,
      snapshot: { removedUser: { id: secondary.id, email: secondary.email, stripeCustomerId: "cus_full" } },
      signedOutSessionsCount: 2,
      moved: {
        "passkey.userId": ["full-passkey"],
        "member.userId": ["full-member"],
        "audit_log.userId": expect.arrayContaining(["full-earlier-audit"]),
        "secondary_email.userId": expect.arrayContaining(["full-alias-secondary", "full-other"]),
        "meeting.createdBy": ["full-meeting"],
        "meeting_recess.startedBy": ["full-recess"],
        "meeting_attendance_event.actorId": ["full-event"],
        "meeting_attendance_event_correction.actorId": ["full-correction"],
      },
      droppedSecondaryEmails: expect.arrayContaining([
        expect.objectContaining({ id: "full-alias-primary" }),
        expect.objectContaining({ id: "full-login-pending" }),
        expect.objectContaining({ id: "full-own-login" }),
      ]),
      meetingAttendance: {
        movedAttendeeIds: ["full-attendee-unshared"],
        consolidated: [
          {
            attendee: { id: "full-attendee-secondary", displayName: "S" },
            into: "full-attendee-primary",
            eventIds: ["full-event"],
            correctionIds: ["full-correction"],
          },
        ],
      },
    });
  });

  it("keeps the account that has used apps, with the primary's email", async () => {
    const { db } = testDb;
    const { primary, secondary } = await createPair("apps");
    await consent(secondary.id, "wiki");
    await db.update(table.user).set({ adminRole: "admin" }).where(eq(table.user.id, primary.id));
    await db
      .insert(table.session)
      .values({ id: "apps-session", userId: primary.id, expiresAt: new Date(Date.now() + 1e9) });

    // The primary is the admin doing the merge, so their own row is the one removed
    const result = await mergeUsers(db, {
      primaryUserId: primary.id,
      secondaryUserId: secondary.id,
      confirmedEmails: { primary: primary.email, secondary: secondary.email },
      actor: { userId: primary.id },
    });
    expect(result).toEqual({ survivingUserId: secondary.id, removedUserId: primary.id });
    // Both accounts are signed out, including the admin who merged their own account away
    expect(await db.select().from(table.session).where(eq(table.session.id, "apps-session"))).toEqual([]);
    const [audit] = await db.select().from(table.auditLog).where(eq(table.auditLog.targetId, secondary.id));
    expect(audit).toMatchObject({ action: "user.merge", userId: secondary.id });

    const survivor = await db.query.user.findFirst({ where: { id: secondary.id } });
    expect(survivor).toMatchObject({
      email: primary.email,
      adminRole: "admin",
      firstNames: "Primary",
      lastName: "Secondary",
      qrToken: "qr_apps",
    });
    expect(await db.query.user.findFirst({ where: { id: primary.id } })).toBeUndefined();
    const emails = await db.select().from(table.secondaryEmail).where(eq(table.secondaryEmail.userId, secondary.id));
    expect(emails.map((email) => email.email)).toEqual([secondary.email]);
    const consents = await db.select().from(table.oidcConsent).where(eq(table.oidcConsent.userId, secondary.id));
    expect(consents).toHaveLength(1);
  });

  it("blocks the merge when both accounts have used apps, even after revoking access", async () => {
    const { db } = testDb;
    const { primary, secondary } = await createPair("both-apps");
    // Revoking deletes the consent, but the forum still knows the primary's sub
    await db.insert(table.auditLog).values({
      id: crypto.randomUUID(),
      userId: primary.id,
      action: "oidc_consent.create",
      targetType: "oidc_client",
      targetId: "forum",
    });
    await consent(secondary.id, "wiki");
    await consent(secondary.id, "forum");

    const merge = mergePair(primary, secondary);
    await expect(merge).rejects.toBeInstanceOf(UserMergeBlockedError);
    await expect(merge).rejects.toMatchObject({
      block: { kind: "both-used-apps", primaryApps: ["Forum"], secondaryApps: ["Forum", "Wiki"] },
    });
    expect(await db.query.user.findFirst({ where: { id: secondary.id } })).toBeDefined();
  });

  it("stops when a typed email doesn't match the account", async () => {
    const { db } = testDb;
    const { primary, secondary } = await createPair("stale");
    const merge = mergePair(primary, secondary, "old-address@example.com");
    await expect(merge).rejects.toMatchObject({ block: { kind: "email-mismatch", account: "secondary" } });
    expect(await db.query.user.findFirst({ where: { id: secondary.id } })).toBeDefined();
  });

  it("blocks the merge when both accounts hold the same membership", async () => {
    const { db } = testDb;
    const { primary, secondary } = await createPair("overlap");
    await db.insert(table.member).values([
      { id: crypto.randomUUID(), userId: primary.id, membershipId: "regular-2026", status: "active" },
      { id: crypto.randomUUID(), userId: secondary.id, membershipId: "regular-2026", status: "awaiting_approval" },
    ]);

    await expect(mergePair(primary, secondary)).rejects.toMatchObject({
      block: {
        kind: "overlapping-membership",
        membershipTypeId: "regular",
        startTime: new Date("2026-08-01"),
        endTime: new Date("2027-07-31"),
      },
    });
    expect(await db.query.user.findFirst({ where: { id: secondary.id } })).toBeDefined();
  });

  it("won't merge the only admin away", async () => {
    const { db } = testDb;
    const { primary, secondary } = await createPair("last-admin");
    await db.update(table.user).set({ adminRole: "readonly" }).where(eq(table.user.adminRole, "admin"));
    await db.update(table.user).set({ adminRole: "admin" }).where(eq(table.user.id, secondary.id));
    try {
      await expect(mergePair(primary, secondary)).rejects.toMatchObject({ block: { kind: "last-admin" } });
    } finally {
      await db.update(table.user).set({ adminRole: "admin" }).where(eq(table.user.id, actor.userId));
    }
    // With another admin left, the same merge goes through
    await expect(mergePair(primary, secondary)).resolves.toMatchObject({ survivingUserId: primary.id });
  });
});
