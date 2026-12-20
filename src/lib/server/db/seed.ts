#!/usr/bin/env node

/* eslint-disable @typescript-eslint/no-non-null-assertion */
import { reset } from "drizzle-seed";
import * as table from "./schema";
import { drizzle } from "drizzle-orm/postgres-js";
import { and, eq, gte, lte, sql } from "drizzle-orm";
import postgres from "postgres";
import { generateUserId } from "../auth/utils";
import { membershipTypesAt } from "../membership/status";
import { academicYearOf } from "../../shared/membership-years";
import { relations } from "./relations";
import { hashClientSecret } from "../oidc/secret";
import { seedMemberHistory } from "./seed-history";

try {
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is not set");

  const client = postgres(process.env.DATABASE_URL);
  const db = drizzle({ client, relations });

  console.log("Resetting database...");
  const { appCustomization: _appCustomization, ...resetSchema } = table;
  await reset(db, resetSchema);
  console.log("Database reset!");

  // Use the built-in light and dark themes unless someone has saved branding settings.
  await db
    .update(table.appCustomization)
    .set({ accentColor: null })
    .where(
      and(
        eq(table.appCustomization.accentColor, "#4f46e5"),
        eq(table.appCustomization.createdAt, table.appCustomization.updatedAt),
      ),
    );

  console.log("Seeding database...");

  // Seed membership types first
  const membershipTypesToSeed = [
    {
      id: "varsinainen-jasen",
      name: { fi: "Varsinainen jäsen", en: "Regular member" },
      description: {
        fi: "Killan toiminnasta kiinnostuneille henkilöille, joilla on tutkintoon johtava opiskeluoikeus tai vaihto-opinto-oikeus Aalto-yliopistossa.",
        en: "For persons interested in the guild's activities who have a right to study leading to a degree or a right to complete exchange studies at Aalto University.",
      },
    },
    {
      id: "ulkojasen",
      name: { fi: "Ulkojäsen", en: "External member" },
      description: {
        fi: "Killan toiminnasta kiinnostuneille henkilöille, jotka ovat suorittaneet toisen asteen tutkinnon tai joilla on tutkintoon johtava opinto-oikeus toisessa korkeakoulussa.",
        en: "For persons interested in the guild's activities who have completed an upper secondary qualification or have a right to study leading to a degree at another higher education institution.",
      },
    },
    {
      id: "alumnijasen",
      name: { fi: "Alumnijäsen", en: "Alumni member" },
      description: {
        fi: "Henkilöille, joilla on aiemmin ollut tutkintoon johtava opiskeluoikeus korkeakoulussa.",
        en: "For persons who previously had a right to study leading to a degree at a higher education institution.",
      },
    },
    {
      id: "kannatusjasen",
      name: { fi: "Kannatusjäsen", en: "Supporting member" },
      description: {
        fi: "Killan toimintaa tukeville henkilöille tai oikeushenkilöille.",
        en: "For persons or legal entities supporting the guild's activities.",
      },
    },
    {
      id: "yhteisojasen",
      name: { fi: "Yhdistysjäsen", en: "Association member" },
      description: {
        fi: "Rekisteröity yhdistys, jonka säännöt ja toimintatarkoitus ovat killan hengen mukaisia, eivätkä miltään osalta riko killan sääntöjä.",
        en: "A registered association whose rules and purpose are in line with the spirit of the guild, and do not in any part violate the guild's rules.",
      },
      purchasable: false,
    },
  ];

  await db.insert(table.membershipType).values(membershipTypesToSeed);
  console.log("Seeded membership types!");

  const rootUserId = generateUserId();
  await db.insert(table.user).values({
    id: rootUserId,
    email: "root@tietokilta.fi",
    firstNames: "Veijo",
    lastName: "Tietokilta",
    homeMunicipality: "Espoo",
    preferredLanguage: "unspecified",
    isAllowedEmails: true,
    adminRole: "admin",
  });

  // Calculate current "membership year" (must have stripe products available)
  const currentYear = academicYearOf(new Date());

  const membershipsToSeed = [
    // 3rd previous period (expired, legacy - no Stripe price)
    {
      id: crypto.randomUUID(),
      membershipTypeId: "varsinainen-jasen",
      stripePriceId: null,
      startTime: new Date(`${currentYear - 3}-08-01`),
      endTime: new Date(`${currentYear - 2}-07-31`),
      requiresStudentVerification: true,
    },
    {
      id: crypto.randomUUID(),
      membershipTypeId: "ulkojasen",
      stripePriceId: null,
      startTime: new Date(`${currentYear - 3}-08-01`),
      endTime: new Date(`${currentYear - 2}-07-31`),
      requiresStudentVerification: false,
    },
    // 2nd previous period (expired, legacy - no Stripe price)
    {
      id: crypto.randomUUID(),
      membershipTypeId: "varsinainen-jasen",
      stripePriceId: null,
      startTime: new Date(`${currentYear - 2}-08-01`),
      endTime: new Date(`${currentYear - 1}-07-31`),
      requiresStudentVerification: true,
    },
    {
      id: crypto.randomUUID(),
      membershipTypeId: "ulkojasen",
      stripePriceId: null,
      startTime: new Date(`${currentYear - 2}-08-01`),
      endTime: new Date(`${currentYear - 1}-07-31`),
      requiresStudentVerification: false,
    },
    // Previous period (with Stripe prices)
    {
      id: crypto.randomUUID(),
      membershipTypeId: "varsinainen-jasen",
      stripePriceId: "price_1R8OQM2a3B4f6jfhOUeOMY74",
      startTime: new Date(`${currentYear - 1}-08-01`),
      endTime: new Date(`${currentYear}-07-31`),
      requiresStudentVerification: true,
    },
    {
      id: crypto.randomUUID(),
      membershipTypeId: "ulkojasen",
      stripePriceId: "price_1R8ORJ2a3B4f6jfheqBz7Pwj",
      startTime: new Date(`${currentYear - 1}-08-01`),
      endTime: new Date(`${currentYear}-07-31`),
      requiresStudentVerification: false,
    },
    {
      id: crypto.randomUUID(),
      membershipTypeId: "kannatusjasen",
      stripePriceId: "price_1R8ORc2a3B4f6jfh4mtYKiXl",
      startTime: new Date(`${currentYear - 1}-08-01`),
      endTime: new Date(`${currentYear}-07-31`),
      requiresStudentVerification: false,
    },
    // Current period (with Stripe prices)
    {
      id: crypto.randomUUID(),
      membershipTypeId: "varsinainen-jasen",
      stripePriceId: "price_1Sqs7c2a3B4f6jfhBiyJfAno",
      startTime: new Date(`${currentYear}-08-01`),
      endTime: new Date(`${currentYear + 1}-07-31`),
      requiresStudentVerification: true,
    },
    {
      id: crypto.randomUUID(),
      membershipTypeId: "ulkojasen",
      stripePriceId: "price_1Sqs7y2a3B4f6jfhHjnWzk9n",
      startTime: new Date(`${currentYear}-08-01`),
      endTime: new Date(`${currentYear + 1}-07-31`),
      requiresStudentVerification: false,
    },
    {
      id: crypto.randomUUID(),
      membershipTypeId: "kannatusjasen",
      stripePriceId: "price_1Sqs8B2a3B4f6jfhB5Ga6AJC",
      startTime: new Date(`${currentYear}-08-01`),
      endTime: new Date(`${currentYear + 1}-07-31`),
      requiresStudentVerification: false,
    },
    // Upcoming period (no Stripe prices yet, no members seeded)
    // Note: Kannatusjäsen replaced by Alumnijäsen starting this period
    {
      id: crypto.randomUUID(),
      membershipTypeId: "varsinainen-jasen",
      stripePriceId: null,
      startTime: new Date(`${currentYear + 1}-08-01`),
      endTime: new Date(`${currentYear + 2}-07-31`),
      requiresStudentVerification: true,
    },
    {
      id: crypto.randomUUID(),
      membershipTypeId: "ulkojasen",
      stripePriceId: null,
      startTime: new Date(`${currentYear + 1}-08-01`),
      endTime: new Date(`${currentYear + 2}-07-31`),
      requiresStudentVerification: false,
    },
    {
      id: crypto.randomUUID(),
      membershipTypeId: "alumnijasen",
      stripePriceId: null,
      startTime: new Date(`${currentYear + 1}-08-01`),
      endTime: new Date(`${currentYear + 2}-07-31`),
      requiresStudentVerification: false,
    },
  ];

  await db.insert(table.membership).values(membershipsToSeed);

  // Member data is kept for at most seven years, the most production will hold
  console.log("Seeding users and their membership history...");
  await seedMemberHistory(db, { currentYear, years: 7 });

  // A single random order lets us sample the group rosters without replacement.
  const allUsers = await db
    .select({ id: table.user.id })
    .from(table.user)
    .orderBy(sql`random()`);

  // Seed association (yhteisöjäsen) memberships and members
  const associationMembershipId = crypto.randomUUID();
  await db.insert(table.membership).values({
    id: associationMembershipId,
    membershipTypeId: "yhteisojasen",
    stripePriceId: null,
    startTime: new Date("2025-08-01"),
    endTime: new Date("2026-07-31"),
    requiresStudentVerification: false,
  });

  const associationMembers = [
    {
      id: crypto.randomUUID(),
      userId: null,
      organizationName: "Automaatio- ja systeemitekniikan kilta AS ry",
      membershipId: associationMembershipId,
      status: "active" as const,
      stripeSessionId: null,
    },
    {
      id: crypto.randomUUID(),
      userId: null,
      organizationName: "Sähköinsinöörikilta ry",
      membershipId: associationMembershipId,
      status: "active" as const,
      stripeSessionId: null,
    },
  ];

  await db.insert(table.member).values(associationMembers);
  console.log(`Seeded ${associationMembers.length} association members!`);

  // Seed guild meetings: last year's vaalikokous (two parts) and this year's vuosikokous
  // with realistic attendance, plus this year's upcoming vaalikokous.
  const minutes = (count: number) => count * 60_000;
  const localTime = (year: number, month: number, day: number, hour: number, minute = 0) =>
    new Date(year, month - 1, day, hour, minute);
  const spread = (from: Date, minMinutes: number, maxMinutes: number) =>
    new Date(from.getTime() + minutes(minMinutes + Math.random() * (maxMinutes - minMinutes)));

  /** Users whose membership of the given type is valid at the given time, in a stable random order. */
  async function membersAt(membershipTypeId: string, at: Date, count: number, excludedUserIds = new Set<string>()) {
    const rows = await db
      .selectDistinctOn([table.user.id], {
        userId: table.user.id,
        firstNames: table.user.firstNames,
        lastName: table.user.lastName,
        email: table.user.email,
      })
      .from(table.member)
      .innerJoin(table.user, eq(table.member.userId, table.user.id))
      .innerJoin(table.membership, eq(table.member.membershipId, table.membership.id))
      .where(
        and(
          eq(table.membership.membershipTypeId, membershipTypeId),
          lte(table.membership.startTime, at),
          gte(table.membership.endTime, at),
        ),
      );
    return rows
      .filter((person) => !excludedUserIds.has(person.userId))
      .toSorted(() => Math.random() - 0.5)
      .slice(0, count)
      .map((person) => ({
        userId: person.userId,
        membershipTypeId,
        displayName: [person.firstNames, person.lastName].filter(Boolean).join(" ") || person.email,
      }));
  }

  /**
   * Seeds a meeting with its full attendance record when it is in the past,
   * or as an upcoming scheduled meeting when it is still ahead of today.
   */
  async function seedMeeting(options: {
    title: string;
    scheduledStartsAt: Date;
    startsAt: Date;
    closedAt: Date;
    attendance: { varsinainen: number; ulko: number; guests: string[]; earlyLeavers: number; shortRecessAt?: Date };
  }) {
    const meetingId = crypto.randomUUID();
    const past = options.closedAt < new Date();
    return db.transaction(async (tx) => {
      await tx.insert(table.meeting).values({
        id: meetingId,
        title: options.title,
        scheduledStartsAt: options.scheduledStartsAt,
        startsAt: past ? options.startsAt : null,
        closedAt: past ? options.closedAt : null,
        // Created two weeks ahead, but never in the future
        createdAt: new Date(Math.min(options.scheduledStartsAt.getTime() - 14 * 24 * minutes(60), Date.now())),
        createdBy: rootUserId,
      });
      if (!past) return 0;
      const { attendance, startsAt, closedAt } = options;

      const regularMembers = await membersAt("varsinainen-jasen", startsAt, attendance.varsinainen);
      const externalMembers = await membersAt(
        "ulkojasen",
        startsAt,
        attendance.ulko,
        new Set(regularMembers.map((person) => person.userId)),
      );
      const people = [
        ...regularMembers,
        ...externalMembers,
        ...attendance.guests.map((displayName) => ({ userId: null, membershipTypeId: null, displayName })),
      ].map((person) => ({ id: crypto.randomUUID(), meetingId, ...person }));
      await tx.insert(table.meetingAttendee).values(people);

      const events: (typeof table.meetingAttendanceEvent.$inferInsert)[] = people.map((person) => ({
        id: crypto.randomUUID(),
        meetingId,
        attendeeId: person.id,
        actorId: rootUserId,
        direction: "in",
        source: "manual",
        membershipTypeId: person.membershipTypeId,
        effectiveAt: spread(startsAt, -15, 20),
      }));
      for (const person of people.slice(0, attendance.earlyLeavers)) {
        events.push({
          id: crypto.randomUUID(),
          meetingId,
          attendeeId: person.id,
          actorId: rootUserId,
          direction: "out",
          source: "manual",
          effectiveAt: spread(startsAt, 60, (closedAt.getTime() - startsAt.getTime()) / minutes(1) - 10),
        });
      }
      if (attendance.shortRecessAt) {
        const recessId = crypto.randomUUID();
        const endedAt = new Date(attendance.shortRecessAt.getTime() + minutes(15));
        await tx.insert(table.meetingRecess).values({
          id: recessId,
          meetingId,
          mode: "track_exits",
          startedAt: attendance.shortRecessAt,
          endedAt,
          startedBy: rootUserId,
          endedBy: rootUserId,
        });
        // A few people step out during the recess and come back after it.
        for (const person of people.slice(attendance.earlyLeavers, attendance.earlyLeavers + 3)) {
          events.push(
            {
              id: crypto.randomUUID(),
              meetingId,
              attendeeId: person.id,
              actorId: rootUserId,
              direction: "out",
              source: "manual",
              effectiveAt: spread(attendance.shortRecessAt, 1, 5),
            },
            {
              id: crypto.randomUUID(),
              meetingId,
              attendeeId: person.id,
              actorId: rootUserId,
              direction: "in",
              source: "manual",
              membershipTypeId: person.membershipTypeId,
              effectiveAt: spread(endedAt, 1, 4),
            },
          );
        }
      }
      await tx.insert(table.meetingAttendanceEvent).values(events);
      return people.length;
    });
  }

  // `currentYear` is the start of the current membership year (August). Meetings are
  // dated relative to it, so the previous year's meetings always carry attendance and
  // this year's become attended once their date has passed.
  const vaalikokous = (year: number) => [
    {
      title: `Vaalikokous ${year}, 1. osa`,
      scheduledStartsAt: localTime(year, 10, 7, 17),
      startsAt: localTime(year, 10, 7, 17, 6),
      closedAt: localTime(year, 10, 7, 21, 40),
      attendance: {
        varsinainen: 98,
        ulko: 2,
        guests: ["Aino Virtanen"],
        earlyLeavers: 9,
        shortRecessAt: localTime(year, 10, 7, 19, 15),
      },
    },
    {
      title: `Vaalikokous ${year}, 2. osa`,
      scheduledStartsAt: localTime(year, 11, 4, 17),
      startsAt: localTime(year, 11, 4, 17, 4),
      closedAt: localTime(year, 11, 4, 22, 15),
      attendance: { varsinainen: 98, ulko: 2, guests: ["Eero Mäkelä"], earlyLeavers: 12 },
    },
  ];
  const vuosikokous = (year: number) => ({
    title: `Vuosikokous ${year}`,
    scheduledStartsAt: localTime(year, 2, 25, 17),
    startsAt: localTime(year, 2, 25, 17, 8),
    closedAt: localTime(year, 2, 25, 19, 30),
    attendance: { varsinainen: 47, ulko: 3, guests: [], earlyLeavers: 4 },
  });
  const seededAttendees = [];
  for (const meeting of [
    ...vaalikokous(currentYear - 1),
    vuosikokous(currentYear),
    ...vaalikokous(currentYear),
    vuosikokous(currentYear + 1),
  ]) {
    seededAttendees.push(await seedMeeting(meeting));
  }
  console.log(
    `Seeded ${seededAttendees.length} meetings with ${seededAttendees.reduce((a, b) => a + b, 0)} attendees!`,
  );

  console.log("Seeding OIDC clients...");
  const hallitus = crypto.randomUUID();
  const hallinto = crypto.randomUUID();
  const oidcClientsToSeed = [
    {
      clientId: "client_homesite",
      name: "Nettisivu",
      clientSecret: hashClientSecret("sec_homesite"),
      redirectUris: [],
      scopes: ["openid", "groups"],
      sharedGroupIds: [hallinto],
      type: "authorization_code" as const,
    },
    {
      clientId: "client_ilmomasiina",
      name: "Ilmomasiina",
      clientSecret: hashClientSecret("sec_ilmomasiina"),
      redirectUris: [],
      scopes: ["openid", "profile", "email", "membership", "groups", "offline_access"],
      sharedGroupIds: [hallinto],
      type: "authorization_code" as const,
    },
  ];

  await db.insert(table.oidcClient).values(oidcClientsToSeed);
  console.log(`Seeded ${oidcClientsToSeed.length} OIDC clients!`);

  const types = await membershipTypesAt(db, new Date());
  const regulars = allUsers
    .filter(({ id }) => types.get(id) === "varsinainen-jasen")
    .slice(0, 38)
    .map(({ id }) => id);
  const alumnus = allUsers.find(({ id }) => id !== rootUserId && !types.has(id));
  if (regulars.length !== 38 || !alumnus) throw new Error("Not enough users for the demo groups");

  // The standard alumni period only starts next year.
  const alumniPeriod = crypto.randomUUID();
  await db.insert(table.membership).values({
    id: alumniPeriod,
    membershipTypeId: "alumnijasen",
    startTime: new Date(`${currentYear}-08-01`),
    endTime: new Date(`${currentYear + 1}-07-31`),
  });
  await db.insert(table.member).values({
    id: crypto.randomUUID(),
    userId: alumnus.id,
    membershipId: alumniPeriod,
    status: "active",
  });

  await db.insert(table.userGroup).values([
    { id: hallitus, slug: "hallitus", displayName: "Hallitus" },
    { id: hallinto, slug: "hallinto", displayName: "Hallinto" },
  ]);
  const board = [rootUserId, ...regulars.slice(0, 8)];
  const administration = [...regulars.slice(8), alumnus.id];
  await db.insert(table.groupInclusion).values({
    id: crypto.randomUUID(),
    parentGroupId: hallinto,
    childGroupId: hallitus,
  });
  await db
    .insert(table.groupAssignment)
    .values([
      ...board.map((userId) => ({ id: crypto.randomUUID(), groupId: hallitus, userId })),
      ...administration.map((userId) => ({ id: crypto.randomUUID(), groupId: hallinto, userId })),
    ]);

  // Seed representative merge-suggestion cases covering every badge:
  // blocks-renewal, past-overlap, different-active-memberships, common-name, and weak.
  const prevRegularId = membershipsToSeed[4]!.id;
  const currentRegularId = membershipsToSeed[7]!.id;
  const currentExternalId = membershipsToSeed[8]!.id;
  const daysAgo = (days: number) => new Date(Date.now() - days * 24 * 60 * 60 * 1000);

  const mergeDemoUsers = {
    // 1. blocks-renewal (paid on one account, unrenewed past member on the other) + prefix/name match
    renewalTarget: {
      id: generateUserId(),
      email: "mikko.korhonen@aalto.fi",
      firstNames: "Mikko",
      lastName: "Korhonen",
      homeMunicipality: "Espoo",
      lastActiveAt: daysAgo(2),
    },
    renewalSource: {
      id: generateUserId(),
      email: "mikko.korhonen@gmail.com",
      firstNames: "Mikko",
      lastName: "Korhonen",
      homeMunicipality: "Espoo",
      lastActiveAt: daysAgo(90),
    },
    // 2. past-overlap (both hold the same active membership) + shared verified secondary email
    overlapA: {
      id: generateUserId(),
      email: "sara.niemi@aalto.fi",
      firstNames: "Sara",
      lastName: "Niemi",
      homeMunicipality: "Helsinki",
      lastActiveAt: daysAgo(5),
    },
    overlapB: {
      id: generateUserId(),
      email: "sara.niemi@iki.fi",
      firstNames: "Sara",
      lastName: "Niemi",
      homeMunicipality: "Helsinki",
      lastActiveAt: daysAgo(15),
    },
    // 3. different-active-memberships (current regular vs current external)
    diffActiveA: {
      id: generateUserId(),
      email: "juho.laine@aalto.fi",
      firstNames: "Juho",
      lastName: "Laine",
      homeMunicipality: "Espoo",
      lastActiveAt: daysAgo(3),
    },
    diffActiveB: {
      id: generateUserId(),
      email: "juho.laine@work.example.fi",
      firstNames: "Juho",
      lastName: "Laine",
      homeMunicipality: "Vantaa",
      lastActiveAt: daysAgo(10),
    },
    // 4. common-name (3 accounts sharing the same first given name + last name)
    commonA: {
      id: generateUserId(),
      email: "aino.v1@example.fi",
      firstNames: "Aino",
      lastName: "Virtanen",
      homeMunicipality: "Espoo",
      lastActiveAt: daysAgo(4),
    },
    commonB: {
      id: generateUserId(),
      email: "avirtanen@aalto.fi",
      firstNames: "Aino Maria",
      lastName: "Virtanen",
      homeMunicipality: "Helsinki",
      lastActiveAt: daysAgo(40),
    },
    commonC: {
      id: generateUserId(),
      email: "aino.k.virtanen@gmail.com",
      firstNames: "Aino",
      lastName: "Virtanen",
      homeMunicipality: "Tampere",
      lastActiveAt: daysAgo(12),
    },
    // 5. weak (email prefix only, different last names)
    weakA: {
      id: generateUserId(),
      email: "teemu@tietokilta.fi",
      firstNames: "Teemu",
      lastName: "Mäkinen",
      homeMunicipality: "Espoo",
      lastActiveAt: daysAgo(7),
    },
    weakB: {
      id: generateUserId(),
      email: "teemu@example.org",
      firstNames: "Teemu",
      lastName: "Koskinen",
      homeMunicipality: "Helsinki",
      lastActiveAt: daysAgo(30),
    },
  };

  await db.insert(table.user).values(
    Object.values(mergeDemoUsers).map((u) => ({
      ...u,
      preferredLanguage: "unspecified" as const,
      adminRole: "none" as const,
    })),
  );

  await db.insert(table.secondaryEmail).values({
    id: crypto.randomUUID(),
    userId: mergeDemoUsers.overlapA.id,
    email: mergeDemoUsers.overlapB.email,
    domain: "iki.fi",
    verifiedAt: daysAgo(20),
  });

  await db.insert(table.member).values([
    {
      id: crypto.randomUUID(),
      userId: mergeDemoUsers.renewalTarget.id,
      membershipId: currentRegularId,
      status: "active",
    },
    { id: crypto.randomUUID(), userId: mergeDemoUsers.renewalSource.id, membershipId: prevRegularId, status: "active" },
    { id: crypto.randomUUID(), userId: mergeDemoUsers.overlapA.id, membershipId: currentRegularId, status: "active" },
    { id: crypto.randomUUID(), userId: mergeDemoUsers.overlapB.id, membershipId: currentRegularId, status: "active" },
    {
      id: crypto.randomUUID(),
      userId: mergeDemoUsers.diffActiveA.id,
      membershipId: currentRegularId,
      status: "active",
    },
    {
      id: crypto.randomUUID(),
      userId: mergeDemoUsers.diffActiveB.id,
      membershipId: currentExternalId,
      status: "active",
    },
    { id: crypto.randomUUID(), userId: mergeDemoUsers.commonA.id, membershipId: currentRegularId, status: "active" },
    { id: crypto.randomUUID(), userId: mergeDemoUsers.commonB.id, membershipId: prevRegularId, status: "resigned" },
    { id: crypto.randomUUID(), userId: mergeDemoUsers.commonC.id, membershipId: alumniPeriod, status: "active" },
    { id: crypto.randomUUID(), userId: mergeDemoUsers.weakA.id, membershipId: currentRegularId, status: "active" },
    { id: crypto.randomUUID(), userId: mergeDemoUsers.weakB.id, membershipId: prevRegularId, status: "resigned" },
  ]);
  console.log("Seeded merge suggestion demo accounts!");

  await client.end();
} catch (e) {
  console.error("Seeding failed:", e);
  process.exit(1);
}
