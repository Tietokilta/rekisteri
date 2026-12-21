import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { eq } from "drizzle-orm";
import { createTestDatabase, stopTestDatabase, type TestDatabase } from "../utils/db";
import * as table from "#lib/server/db/schema.js";
import type { MemberStatus } from "#lib/shared/enums.js";
import {
  canonicalUserPair,
  findMergeSuggestions,
  recordMergeDismissal,
  type MergeSuggestion,
} from "../../src/lib/server/merge-suggestions";
import { mergeUsers } from "../../src/lib/server/user-merge";

const now = new Date("2026-11-28T12:00:00Z");
const lastPeriod = { startTime: new Date("2025-08-01"), endTime: new Date("2026-07-31") };
const thisPeriod = { startTime: new Date("2026-08-01"), endTime: new Date("2027-07-31") };

describe("merge suggestions", () => {
  let testDb: TestDatabase;
  let db: TestDatabase["db"];
  const membershipIds: Record<"last" | "this", string> = { last: "", this: "" };

  type UserInput = {
    firstNames?: string | null;
    lastName?: string | null;
    email?: string;
    secondaryEmails?: { email: string; verified: boolean; expiresAt?: Date }[];
    memberships?: { period: "last" | "this"; status: MemberStatus }[];
    lastActiveAt?: Date;
    adminRole?: "none" | "readonly" | "admin";
  };

  /** A unique token, so each test's names and addresses only match its own accounts. */
  const unique = () => `t${crypto.randomUUID().slice(0, 8)}`;

  async function createUser({
    firstNames = null,
    lastName = null,
    email = `${unique()}@example.com`,
    secondaryEmails = [],
    memberships = [],
    lastActiveAt,
    adminRole = "none",
  }: UserInput) {
    const id = crypto.randomUUID();
    await db.insert(table.user).values({ id, email, firstNames, lastName, lastActiveAt, adminRole });
    for (const secondary of secondaryEmails) {
      await db.insert(table.secondaryEmail).values({
        id: crypto.randomUUID(),
        userId: id,
        email: secondary.email,
        domain: secondary.email.split("@", 2)[1] ?? "",
        verifiedAt: secondary.verified ? new Date() : null,
        expiresAt: secondary.expiresAt ?? null,
      });
    }
    for (const { period, status } of memberships) {
      await db
        .insert(table.member)
        .values({ id: crypto.randomUUID(), userId: id, membershipId: membershipIds[period], status });
    }
    return id;
  }

  /** Suggestions between the given accounts only, in ranked order. */
  async function suggestionsAmong(...userIds: string[]) {
    const ids = new Set(userIds);
    return (await findMergeSuggestions(db, now)).filter((s) => ids.has(s.primaryUserId) && ids.has(s.secondaryUserId));
  }

  function pairOf(suggestions: MergeSuggestion[], a: string, b: string) {
    return suggestions.find(
      (s) => canonicalUserPair(s.primaryUserId, s.secondaryUserId).join(":") === canonicalUserPair(a, b).join(":"),
    );
  }

  beforeAll(async () => {
    testDb = await createTestDatabase();
    db = testDb.db;
    await db.insert(table.membershipType).values({ id: "regular", name: { fi: "Varsinainen", en: "Regular" } });
    for (const [key, period] of [
      ["last", lastPeriod],
      ["this", thisPeriod],
    ] as const) {
      membershipIds[key] = crypto.randomUUID();
      await db.insert(table.membership).values({ id: membershipIds[key], membershipTypeId: "regular", ...period });
    }
  }, 120_000);

  afterAll(async () => {
    await stopTestDatabase(testDb);
  });

  it("pairs the same first given name and last name, ignoring case, spacing and other given names", async () => {
    const last = unique();
    const a = await createUser({ firstNames: "Matti Juhani", lastName: last });
    const b = await createUser({ firstNames: " matti ", lastName: `  ${last.toUpperCase()} ` });
    const c = await createUser({ firstNames: "Juhani Matti", lastName: last });

    const suggestions = await suggestionsAmong(a, b, c);
    expect(suggestions).toHaveLength(1);
    expect(pairOf(suggestions, a, b)).toMatchObject({ sameName: true, nameCount: 2, weak: false });
  });

  it("needs both names to match by name", async () => {
    const a = await createUser({ firstNames: "Maija", lastName: null });
    const b = await createUser({ firstNames: "Maija", lastName: null });
    expect(await suggestionsAmong(a, b)).toEqual([]);
  });

  it("pairs a shared address through a verified secondary email, but not an unverified one", async () => {
    const shared = `${unique()}@aalto.fi`;
    const a = await createUser({ email: shared });
    const b = await createUser({ secondaryEmails: [{ email: shared.toUpperCase(), verified: true }] });
    const unverified = `${unique()}@aalto.fi`;
    const c = await createUser({ email: unverified });
    const d = await createUser({ secondaryEmails: [{ email: unverified, verified: false }] });

    const suggestions = await suggestionsAmong(a, b, c, d);
    expect(suggestions).toHaveLength(1);
    expect(pairOf(suggestions, a, b)).toMatchObject({
      sharedAddresses: [shared],
      sharedLocalParts: [],
      weak: false,
    });
  });

  it("marks a pair matched only by the email local part as weak and ranks it last", async () => {
    const local = unique();
    const last = unique();
    const a = await createUser({ email: `${local}@gmail.com` });
    const b = await createUser({ secondaryEmails: [{ email: `${local}@aalto.fi`, verified: true }] });
    const c = await createUser({ firstNames: "Liisa", lastName: last });
    const d = await createUser({ firstNames: "Liisa", lastName: last });

    const suggestions = await suggestionsAmong(a, b, c, d);
    expect(pairOf(suggestions, a, b)).toMatchObject({ weak: true, sameName: false, sharedLocalParts: [local] });
    expect(suggestions.map((s) => s.weak)).toEqual([false, true]);
  });

  it("ranks a name and local part match above a name match alone", async () => {
    const last = unique();
    const local = unique();
    const nameOnly = [
      await createUser({ firstNames: "Pekka", lastName: last }),
      await createUser({ firstNames: "Pekka", lastName: last }),
    ];
    const last2 = unique();
    const both = [
      await createUser({ firstNames: "Pekka", lastName: last2, email: `${local}@gmail.com` }),
      await createUser({ firstNames: "Pekka", lastName: last2, email: `${local}@aalto.fi` }),
    ];

    const suggestions = await suggestionsAmong(...nameOnly, ...both);
    expect(suggestions.map((s) => s.sharedLocalParts)).toEqual([[local], []]);
  });

  it("counts accounts sharing a common name and ranks those pairs lower", async () => {
    // Alphabetically the common name would come first
    const common = `a${unique()}`;
    const rare = `z${unique()}`;
    const commons = [
      await createUser({ firstNames: "Mikko", lastName: common }),
      await createUser({ firstNames: "Mikko", lastName: common }),
      await createUser({ firstNames: "Mikko", lastName: common }),
    ];
    const rares = [
      await createUser({ firstNames: "Mikko", lastName: rare }),
      await createUser({ firstNames: "Mikko", lastName: rare }),
    ];

    const suggestions = await suggestionsAmong(...commons, ...rares);
    expect(suggestions).toHaveLength(4);
    expect(suggestions[0]).toMatchObject({ nameCount: 2 });
    expect(suggestions.slice(1).map((s) => s.nameCount)).toEqual([3, 3, 3]);
  });

  it("flags and ranks lower a pair that held the same membership, likely two people", async () => {
    // Alphabetically the overlapping pair would come first
    const twins = `a${unique()}`;
    const one = `z${unique()}`;
    const twinA = await createUser({
      firstNames: "Anna",
      lastName: twins,
      memberships: [{ period: "last", status: "active" }],
    });
    const twinB = await createUser({
      firstNames: "Anna",
      lastName: twins,
      memberships: [{ period: "last", status: "active" }],
    });
    const resigned = [
      await createUser({ firstNames: "Anna", lastName: one, memberships: [{ period: "last", status: "active" }] }),
      await createUser({ firstNames: "Anna", lastName: one, memberships: [{ period: "last", status: "resigned" }] }),
    ];

    const suggestions = await suggestionsAmong(twinA, twinB, ...resigned);
    expect(suggestions.map((s) => s.pastOverlap)).toEqual([false, true]);
    expect(pairOf(suggestions, twinA, twinB)?.pastOverlap).toBe(true);
  });

  it("lists pairs that block renewal first and keeps the account with this period's membership", async () => {
    const strong = `${unique()}@aalto.fi`;
    const last = unique();
    // Strong evidence, but neither account holds this period's membership
    const neither = [
      await createUser({ email: strong }),
      await createUser({ secondaryEmails: [{ email: strong, verified: true }] }),
    ];
    const unpaid = await createUser({
      firstNames: "Ville",
      lastName: last,
      memberships: [{ period: "last", status: "active" }],
      lastActiveAt: new Date("2026-11-01"),
    });
    const paid = await createUser({
      firstNames: "Ville",
      lastName: last,
      memberships: [{ period: "this", status: "awaiting_approval" }],
    });

    const suggestions = await suggestionsAmong(...neither, unpaid, paid);
    expect(suggestions[0]).toMatchObject({
      primaryUserId: paid,
      secondaryUserId: unpaid,
      blocksRenewal: true,
      unrenewedAccount: "secondary",
    });
    expect(suggestions[1]).toMatchObject({ blocksRenewal: false, unrenewedAccount: null });
  });

  it("keeps the paid account even when it lists the other's email, which the merge drops", async () => {
    const old = `${unique()}@iki.fi`;
    const unpaid = await createUser({ email: old, memberships: [{ period: "last", status: "active" }] });
    const paid = await createUser({
      secondaryEmails: [{ email: old, verified: true }],
      memberships: [{ period: "this", status: "active" }],
    });
    const [suggestion] = await suggestionsAmong(unpaid, paid);
    expect(suggestion).toMatchObject({
      primaryUserId: paid,
      secondaryUserId: unpaid,
      sharedAddresses: [old],
      blocksRenewal: true,
    });

    // The merge in the suggested direction goes through
    const admin = await createUser({ adminRole: "admin" });
    const paidEmail = (await db.query.user.findFirst({ where: { id: paid } }))?.email ?? "";
    await expect(
      mergeUsers(db, {
        primaryUserId: paid,
        secondaryUserId: unpaid,
        confirmedEmails: { primary: paidEmail, secondary: old },
        actor: { userId: admin },
      }),
    ).resolves.toMatchObject({ survivingUserId: paid, removedUserId: unpaid });
  });

  it("doesn't mark renewal for an account that was never a member", async () => {
    const last = unique();
    const member = await createUser({
      firstNames: "Tiina",
      lastName: last,
      memberships: [{ period: "this", status: "active" }],
    });
    const never = await createUser({ firstNames: "Tiina", lastName: last });
    expect(await suggestionsAmong(member, never)).toMatchObject([{ blocksRenewal: false }]);
  });

  it("ignores a local part shared by more than five accounts", async () => {
    const crowded = unique();
    const six = [];
    for (let i = 0; i < 6; i++) six.push(await createUser({ email: `${crowded}@domain${i}.fi` }));
    const shared = unique();
    const five = [];
    for (let i = 0; i < 5; i++) five.push(await createUser({ email: `${shared}@domain${i}.fi` }));

    expect(await suggestionsAmong(...six)).toEqual([]);
    expect(await suggestionsAmong(...five)).toHaveLength(10);
  });

  it("doesn't mark renewal for an account that was only ever rejected", async () => {
    const last = unique();
    const member = await createUser({
      firstNames: "Kalle",
      lastName: last,
      memberships: [{ period: "this", status: "active" }],
    });
    const rejected = await createUser({
      firstNames: "Kalle",
      lastName: last,
      memberships: [{ period: "last", status: "rejected" }],
    });
    expect(await suggestionsAmong(member, rejected)).toMatchObject([{ blocksRenewal: false }]);
  });

  it("keeps the admin account, since the merge keeps only the kept account's role", async () => {
    const last = unique();
    const admin = await createUser({
      firstNames: "Riikka",
      lastName: last,
      adminRole: "admin",
      memberships: [{ period: "last", status: "active" }],
    });
    const paid = await createUser({
      firstNames: "Riikka",
      lastName: last,
      memberships: [{ period: "this", status: "active" }],
    });
    expect(await suggestionsAmong(admin, paid)).toMatchObject([
      { primaryUserId: admin, secondaryUserId: paid, blocksRenewal: true, unrenewedAccount: "primary" },
    ]);
  });

  it("doesn't treat an expired secondary email as a shared address", async () => {
    const address = `${unique()}@aalto.fi`;
    const current = await createUser({ email: address });
    const former = await createUser({
      secondaryEmails: [{ email: address, verified: true, expiresAt: new Date("2026-01-01") }],
    });
    expect(await suggestionsAmong(current, former)).toEqual([]);
  });

  it("pairs a name shared by up to ten accounts, but not more", async () => {
    const crowded = unique();
    const eleven = [];
    for (let i = 0; i < 11; i++) eleven.push(await createUser({ firstNames: "Matti", lastName: crowded }));
    const shared = unique();
    const ten = [];
    for (let i = 0; i < 10; i++) ten.push(await createUser({ firstNames: "Matti", lastName: shared }));

    expect(await suggestionsAmong(...eleven)).toEqual([]);
    expect(await suggestionsAmong(...ten)).toHaveLength(45);
  });

  it("keeps same-name evidence on a crowded name's pair found by address", async () => {
    const crowded = unique();
    const others = [];
    for (let i = 0; i < 10; i++) others.push(await createUser({ firstNames: "Jukka", lastName: crowded }));
    const address = `${unique()}@iki.fi`;
    const a = await createUser({ firstNames: "Jukka", lastName: crowded, email: address });
    const b = await createUser({
      firstNames: "Jukka",
      lastName: crowded,
      secondaryEmails: [{ email: address, verified: true }],
    });

    expect(await suggestionsAmong(...others, a, b)).toMatchObject([
      { sameName: true, nameCount: 12, sharedAddresses: [address] },
    ]);
  });

  it("dismisses quietly when an account was merged or deleted meanwhile", async () => {
    const last = unique();
    const a = await createUser({ firstNames: "Leena", lastName: last });
    const gone = await createUser({ firstNames: "Leena", lastName: last });
    const admin = await createUser({ adminRole: "admin" });
    await db.delete(table.user).where(eq(table.user.id, gone));

    await expect(recordMergeDismissal(db, a, gone, admin)).resolves.toBeUndefined();
  });

  it("still fails to dismiss when the dismissing admin is gone", async () => {
    const last = unique();
    const a = await createUser({ firstNames: "Ilkka", lastName: last });
    const b = await createUser({ firstNames: "Ilkka", lastName: last });
    const admin = await createUser({ adminRole: "admin" });
    await db.delete(table.user).where(eq(table.user.id, admin));

    await expect(recordMergeDismissal(db, a, b, admin)).rejects.toMatchObject({
      cause: { constraint_name: "user_merge_dismissal_dismissed_by_user_id_fkey" },
    });
  });

  it("ranks a shared address with a matching name above one without", async () => {
    const withName = `${unique()}@iki.fi`;
    const last = unique();
    const named = [
      await createUser({ firstNames: "Saara", lastName: last, email: withName }),
      await createUser({ firstNames: "Saara", lastName: last, secondaryEmails: [{ email: withName, verified: true }] }),
    ];
    // Without names this pair would sort first alphabetically
    const withoutName = `${unique()}@iki.fi`;
    const unnamed = [
      await createUser({ email: withoutName }),
      await createUser({ secondaryEmails: [{ email: withoutName, verified: true }] }),
    ];

    const suggestions = await suggestionsAmong(...named, ...unnamed);
    expect(suggestions.map((s) => s.sameName)).toEqual([true, false]);
  });

  it("stores a dismissal in canonical order, once", async () => {
    const a = await createUser({});
    const b = await createUser({});
    const admin = await createUser({ adminRole: "admin" });
    await recordMergeDismissal(db, b, a, admin);
    await recordMergeDismissal(db, a, b, admin);

    const [userAId, userBId] = canonicalUserPair(a, b);
    const rows = await db.select().from(table.userMergeDismissal).where(eq(table.userMergeDismissal.userAId, userAId));
    expect(rows).toMatchObject([{ userAId, userBId, dismissedBy: admin }]);
  });

  it("doesn't count a pending payment or a resignation as this period's membership", async () => {
    const last = unique();
    const a = await createUser({
      firstNames: "Olli",
      lastName: last,
      memberships: [{ period: "this", status: "awaiting_payment" }],
    });
    const b = await createUser({
      firstNames: "Olli",
      lastName: last,
      memberships: [{ period: "this", status: "resigned" }],
    });
    expect(await suggestionsAmong(a, b)).toMatchObject([{ blocksRenewal: false }]);
  });

  it("keeps the more recently active account when membership doesn't decide", async () => {
    const last = unique();
    const older = await createUser({ firstNames: "Eero", lastName: last, lastActiveAt: new Date("2025-01-01") });
    const newer = await createUser({ firstNames: "Eero", lastName: last, lastActiveAt: new Date("2026-10-01") });
    expect(await suggestionsAmong(older, newer)).toMatchObject([{ primaryUserId: newer, secondaryUserId: older }]);
  });

  it("leaves out a dismissed pair", async () => {
    const last = unique();
    const a = await createUser({ firstNames: "Sanna", lastName: last });
    const b = await createUser({ firstNames: "Sanna", lastName: last });
    const c = await createUser({ firstNames: "Sanna", lastName: last });
    const [userAId, userBId] = canonicalUserPair(b, a);
    await db.insert(table.userMergeDismissal).values({ userAId, userBId });

    const suggestions = await suggestionsAmong(a, b, c);
    expect(suggestions).toHaveLength(2);
    expect(pairOf(suggestions, a, b)).toBeUndefined();
    // The name still counts all three accounts
    expect(suggestions.map((s) => s.nameCount)).toEqual([3, 3]);
  });

  it("flags pairs that currently hold different active memberships", async () => {
    const altTypeId = `alt-${unique()}`;
    const altMembershipId = crypto.randomUUID();
    await db.insert(table.membershipType).values({ id: altTypeId, name: { fi: "Alumni", en: "Alumni" } });
    await db.insert(table.membership).values({ id: altMembershipId, membershipTypeId: altTypeId, ...thisPeriod });

    const last = unique();
    const a = await createUser({
      firstNames: "Kaisa",
      lastName: last,
      memberships: [{ period: "this", status: "active" }],
    });
    const b = await createUser({ firstNames: "Kaisa", lastName: last });
    await db.insert(table.member).values({
      id: crypto.randomUUID(),
      userId: b,
      membershipId: altMembershipId,
      status: "active",
    });

    expect(await suggestionsAmong(a, b)).toMatchObject([{ differentActiveMemberships: true, pastOverlap: false }]);
  });
});
