import assert from "node:assert";
import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, vi } from "vitest";
import { and, eq } from "drizzle-orm";
import { createTestDatabase, stopTestDatabase, type TestDatabase } from "../utils/db";
import { runCommand, type RemoteUser } from "../utils/call-remote";
import * as table from "#lib/server/db/schema.js";
import type { MemberStatus } from "#lib/shared/enums.js";
import type { SendEmailOptions } from "#lib/server/mailer/types.js";

const { sendEmail } = vi.hoisted(() => ({
  sendEmail: vi.fn<(options: SendEmailOptions) => Promise<{ status: number; id: string; message: string }>>(),
}));

vi.mock("#lib/server/payment/index.js", () => ({ stripe: {} }));
vi.mock("#lib/server/mailer/index.js", () => ({ sendEmail }));
// memberResignRule stays at its "§67" default to verify §8 notices never cite §67
vi.mock("#lib/server/customization/cache.js", () => ({
  getCustomizations: async () => ({
    organizationName: { fi: "Tietokilta", en: "Tietokilta" },
    overseerContact: "hallitus@tietokilta.fi",
    memberResignRule: "§67",
  }),
}));

const DEFAULT_REASON_FI = "Eronneeksi katsominen (sääntöjen 8 § 2 mom.) — jäsenmaksu maksamatta";
const period = { startTime: new Date("2025-08-01T00:00:00Z"), endTime: new Date("2026-07-31T23:59:59Z") };
const memberships = { regular: crypto.randomUUID(), external: crypto.randomUUID() };

let testDb: TestDatabase;
let db: TestDatabase["db"];
let admin: RemoteUser;
let members: typeof import("../../src/routes/[locale=locale]/(app)/admin/members/data.remote");

async function createPerson(
  values: Partial<typeof table.user.$inferInsert> = {},
  status: MemberStatus = "active",
  membership: keyof typeof memberships = "regular",
) {
  const userId = crypto.randomUUID();
  const memberId = crypto.randomUUID();
  const email = `${userId}@example.com`;
  await db.insert(table.user).values({ id: userId, email, firstNames: "Teemu", lastName: "Teekkari", ...values });
  await db.insert(table.member).values({ id: memberId, userId, membershipId: memberships[membership], status });
  return { userId, memberId, email };
}

async function statusOf(memberId: string) {
  const [row] = await db
    .select({ status: table.member.status })
    .from(table.member)
    .where(eq(table.member.id, memberId));
  return row?.status;
}

/** The notice audit entry for these member rows, and the decision entry it points to */
async function auditFor(memberIds: string[]) {
  const [notice] = await db
    .select()
    .from(table.auditLog)
    .where(
      and(eq(table.auditLog.action, "member.deem_resigned_notice"), eq(table.auditLog.targetId, memberIds.join(","))),
    );
  assert(notice);
  const metadata = notice.metadata as { decisionAuditId: string };
  const [decision] = await db.select().from(table.auditLog).where(eq(table.auditLog.id, metadata.decisionAuditId));
  return { notice: notice.metadata, decision };
}

const sentMails = () => sendEmail.mock.calls.map(([options]) => options);
const bulk = (memberIds: string[], reason?: string, user = admin) =>
  runCommand(members.bulkMarkMembersResigned, { memberIds, reason }, user);
const single = (memberId: string, reason?: string) =>
  runCommand(members.markMemberResigned, { memberId, reason }, admin);

beforeAll(async () => {
  testDb = await createTestDatabase();
  db = testDb.db;
  const id = crypto.randomUUID();
  const [row] = await db
    .insert(table.user)
    .values({ id, email: `${id}@example.com`, adminRole: "admin" })
    .returning();
  assert(row);
  admin = row;

  const types = { regular: crypto.randomUUID(), external: crypto.randomUUID() };
  await db.insert(table.membershipType).values([
    { id: types.regular, name: { fi: "Varsinainen jäsen", en: "Regular member" } },
    { id: types.external, name: { fi: "Ulkojäsen", en: "External member" } },
  ]);
  await db.insert(table.membership).values([
    { id: memberships.regular, membershipTypeId: types.regular, ...period },
    { id: memberships.external, membershipTypeId: types.external, ...period },
  ]);

  // The remote functions read the app's own DB module, so point it at this file's database first
  const { env } = await import("../../src/lib/server/env");
  Object.assign(env, { DATABASE_URL: testDb.connectionUri });
  members = await import("../../src/routes/[locale=locale]/(app)/admin/members/data.remote");
});

afterAll(async () => {
  await stopTestDatabase(testDb);
});

beforeEach(() => {
  sendEmail.mockReset();
  sendEmail.mockResolvedValue({ status: 200, id: "<mock@test>", message: "ok" });
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("deemed-resigned notices (§8)", () => {
  it("emails each processed member at their register email in their own language", async () => {
    const fi = await createPerson({ firstNames: "Matti", preferredName: "Masa", preferredLanguage: "finnish" });
    const unspecified = await createPerson();
    const en = await createPerson({ firstNames: "Alex", preferredLanguage: "english" });
    const resigned = await createPerson({}, "resigned");
    const awaiting = await createPerson({}, "awaiting_approval");
    await db.insert(table.secondaryEmail).values({
      id: crypto.randomUUID(),
      userId: fi.userId,
      email: `${fi.userId}@aalto.fi`,
      domain: "aalto.fi",
      verifiedAt: new Date("2025-09-01T00:00:00Z"),
    });
    const processed = [fi.memberId, unspecified.memberId, en.memberId];

    // 22:30 UTC on 6.12. is 00:30 on 7.12. in Helsinki. Date alone is mocked, so postgres.js timers keep running
    vi.setSystemTime(new Date("2026-12-06T22:30:00Z"));
    const reason = "Jäsenmaksu maksamatta kaudelta 2026–2027";
    const result = await bulk([...processed, resigned.memberId, awaiting.memberId, "missing"], reason);

    expect(result).toMatchObject({ processedCount: 3, notices: { sentCount: 3, failed: [] } });
    expect(await statusOf(fi.memberId)).toBe("resigned");
    expect(await statusOf(awaiting.memberId)).toBe("awaiting_approval");

    const [fiMail, defaultMail, enMail] = sentMails();
    expect(sentMails().map((mail) => mail.to)).toEqual([fi.email, unspecified.email, en.email]);
    expect(fiMail?.subject).toBe("Tietokilta: ilmoitus eronneeksi katsomisesta");
    expect(fiMail?.text).toContain("Hei Masa,");
    expect(fiMail?.text).toContain("Päätöspäivä: 7. joulukuuta 2026");
    expect(fiMail?.text).toContain(`Syy: ${reason}`);
    expect(fiMail?.text).not.toContain("§67");
    expect(defaultMail?.subject).toBe("Tietokilta: ilmoitus eronneeksi katsomisesta");
    expect(enMail?.subject).toBe("Tietokilta: notice of deemed resignation");
    expect(enMail?.text).toContain("Decision date: 7 December 2026");

    const audit = await auditFor(processed);
    expect(audit.decision).toMatchObject({
      action: "member.bulk_deem_resigned",
      metadata: { requestedCount: 6, processedCount: 3, reason, memberIds: processed },
    });
    expect(audit.notice).toMatchObject({
      decisionDate: "2026-12-06T22:30:00.000Z",
      sentMemberIds: processed,
      failedMemberIds: [],
      sentCount: 3,
      failedCount: 0,
    });
  });

  it("localizes the default reason per recipient and records it in Finnish in the audit log", async () => {
    const fi = await createPerson({ preferredLanguage: "finnish" });
    const en = await createPerson({ preferredLanguage: "english" });

    await bulk([fi.memberId, en.memberId]);

    const [fiMail, enMail] = sentMails();
    expect(fiMail?.text).toContain(`Syy: ${DEFAULT_REASON_FI}`);
    expect(enMail?.text).toContain("Reason: Deemed resigned (bylaws §8 p2) — membership fee unpaid");
    const audit = await auditFor([fi.memberId, en.memberId]);
    expect(audit.decision?.metadata).toMatchObject({ reason: DEFAULT_REASON_FI });
  });

  it("sends the single-member notice with the reason the admin typed", async () => {
    const person = await createPerson({ preferredLanguage: "english" });

    const result = await single(person.memberId, "Fee unpaid since August");

    expect(result.notices).toEqual({ sentCount: 1, failed: [] });
    expect(sentMails()[0]?.text).toContain("Reason: Fee unpaid since August");
    const audit = await auditFor([person.memberId]);
    expect(audit.decision).toMatchObject({
      action: "member.deem_resigned",
      targetId: person.memberId,
      metadata: { previousStatus: "active", reason: "Fee unpaid since August" },
    });
    expect(audit.notice).toMatchObject({ sentMemberIds: [person.memberId] });
  });

  it("keeps the resignation when a send fails and reports who was not notified", async () => {
    const ok = await createPerson();
    const fail = await createPerson({ firstNames: "Fail", lastName: "Person" });
    sendEmail.mockImplementation(async (options) => {
      if (options.to === fail.email) throw new Error("SMTP 550 mailbox unavailable");
      return { status: 200, id: "<ok@test>", message: "ok" };
    });

    const result = await bulk([ok.memberId, fail.memberId], "Unpaid fee");

    expect(await statusOf(fail.memberId)).toBe("resigned");
    expect(result.notices).toEqual({
      sentCount: 1,
      failed: [
        {
          memberId: fail.memberId,
          memberName: "Fail Person",
          email: fail.email,
          reason: "send_failed",
          memberships: [
            {
              name: { fi: "Varsinainen jäsen", en: "Regular member" },
              startDate: period.startTime,
              endDate: period.endTime,
            },
          ],
        },
      ],
    });
    const audit = await auditFor([ok.memberId, fail.memberId]);
    expect(audit.notice).toMatchObject({
      sentMemberIds: [ok.memberId],
      failedMemberIds: [fail.memberId],
      failures: [
        { memberId: fail.memberId, email: fail.email, reason: "send_failed", error: "SMTP 550 mailbox unavailable" },
      ],
    });
  });

  it("reports an organization without an email as not sent", async () => {
    const orgId = crypto.randomUUID();
    await db
      .insert(table.member)
      .values({ id: orgId, organizationName: "Testiyhdistys ry", membershipId: memberships.regular, status: "active" });

    const result = await single(orgId);

    expect(await statusOf(orgId)).toBe("resigned");
    expect(sendEmail).not.toHaveBeenCalled();
    expect(result.notices).toMatchObject({
      sentCount: 0,
      failed: [{ memberId: orgId, memberName: "Testiyhdistys ry", email: null, reason: "no_email" }],
    });
    const audit = await auditFor([orgId]);
    expect(audit.notice).toMatchObject({ failures: [{ memberId: orgId, email: null, reason: "no_email" }] });
  });

  it("sends one email per person covering all their resigned memberships", async () => {
    const first = await createPerson({ preferredLanguage: "finnish" });
    const secondId = crypto.randomUUID();
    await db
      .insert(table.member)
      .values({ id: secondId, userId: first.userId, membershipId: memberships.external, status: "active" });

    const result = await bulk([first.memberId, secondId]);

    expect(result).toMatchObject({ processedCount: 2, notices: { sentCount: 1 } });
    expect(sendEmail).toHaveBeenCalledTimes(1);
    expect(sentMails()[0]?.text).toContain(
      "Jäsenyys: Varsinainen jäsen (1. elokuuta 2025 – 31. heinäkuuta 2026), Ulkojäsen (1. elokuuta 2025 – 31. heinäkuuta 2026)",
    );
    const audit = await auditFor([first.memberId, secondId]);
    expect(audit.notice).toMatchObject({ sentMemberIds: [first.memberId, secondId] });
  });

  it("stops sending once the time budget runs out and reports the rest as failed", async () => {
    const first = await createPerson();
    const second = await createPerson();
    vi.spyOn(AbortSignal, "timeout").mockReturnValue(AbortSignal.abort());

    const result = await bulk([first.memberId, second.memberId]);

    expect(sendEmail).not.toHaveBeenCalled();
    expect(await statusOf(first.memberId)).toBe("resigned");
    expect(result.notices.failed.map((f) => [f.memberId, f.reason])).toEqual([
      [first.memberId, "send_failed"],
      [second.memberId, "send_failed"],
    ]);
  });

  it("sends nothing when the decision rolls back or nobody can be deemed resigned", async () => {
    const active = await createPerson();
    // An admin id that doesn't exist violates audit_log's foreign key inside the transaction
    const ghostAdmin = { ...admin, id: crypto.randomUUID() };
    await expect(bulk([active.memberId], "Unpaid fee", ghostAdmin)).rejects.toMatchObject({
      cause: { constraint_name: "audit_log_user_id_user_id_fk" },
    });
    expect(await statusOf(active.memberId)).toBe("active");

    const resigned = await createPerson({}, "resigned");
    await expect(bulk([resigned.memberId])).rejects.toMatchObject({ status: 400 });
    await expect(single(resigned.memberId)).rejects.toMatchObject({ status: 400 });

    expect(sendEmail).not.toHaveBeenCalled();
  });
});
