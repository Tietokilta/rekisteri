#!/usr/bin/env node

/* eslint-disable @typescript-eslint/no-non-null-assertion */
import { seed, reset } from "drizzle-seed";
import * as table from "./schema";
import { drizzle } from "drizzle-orm/postgres-js";
import { and, eq, gte, lte, sql } from "drizzle-orm";
import postgres from "postgres";
import { generateUserId } from "../auth/utils";
import { membershipTypesAt } from "../membership/status";
import { academicYearOf } from "../../shared/membership-years";
import { relations } from "./relations";
import { hashClientSecret } from "../oidc/secret";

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

  const insertedMemberships = await db
    .insert(table.membership)
    .values(membershipsToSeed)
    .returning({ id: table.membership.id, endTime: table.membership.endTime });

  // Direct weights for each membership (must sum to 1.0 for memberships that should have members)
  const weights = [
    0.045, // 3rd prev varsinainen (5% of users * 90% varsinainen)
    0.005, // 3rd prev ulkojäsen (5% of users * 10% ulkojäsen)
    0.135, // 2nd prev varsinainen (15% of users * 90% varsinainen)
    0.015, // 2nd prev ulkojäsen (15% of users * 10% ulkojäsen)
    0.27, // Previous varsinainen (30% of users * 90% varsinainen)
    0.027, // Previous ulkojäsen (30% of users * 9% ulkojäsen)
    0.003, // Previous kannatusjäsen (30% of users * 1% kannatusjäsen)
    0.45, // Current varsinainen (50% of users * 90% varsinainen)
    0.045, // Current ulkojäsen (50% of users * 9% ulkojäsen)
    0.005, // Current kannatusjäsen (50% of users * 1% kannatusjäsen)
    // Upcoming memberships - no members seeded (upcoming period)
    0, // Next varsinainen
    0, // Next ulkojäsen
    0, // Next alumnijäsen
  ];

  // Seed users only first
  console.log("Seeding users...");
  await seed(db, { user: table.user }, { count: 1000, version: "2" }).refine((f) => ({
    user: {
      columns: {
        homeMunicipality: f.state(),
        preferredLanguage: f.default({ defaultValue: "unspecified" }),
        adminRole: f.default({ defaultValue: "none" }),
        stripeCustomerId: f.default({ defaultValue: null }),
        preferredName: f.default({ defaultValue: null }),
      },
    },
  }));

  // A single random order lets us sample the group rosters without replacement.
  const allUsers = await db
    .select({ id: table.user.id })
    .from(table.user)
    .orderBy(sql`random()`);

  console.log("Seeding members with unique memberships per user...");

  // Helper to select weighted random membership
  function selectWeightedMembership(exclude?: string): string {
    // Excluding the first period must not spill its weight into a future period.
    const excluded = insertedMemberships.findIndex((m) => m.id === exclude);
    const random = Math.random() * (1 - (weights[excluded] ?? 0));
    let cumulativeWeight = 0;

    for (let i = 0; i < insertedMemberships.length; i++) {
      // Skip if this is the excluded membership
      if (exclude && insertedMemberships[i]!.id === exclude) continue;

      cumulativeWeight += weights[i]!;
      if (random < cumulativeWeight) {
        return insertedMemberships[i]!.id;
      }
    }
    throw new Error("Invalid membership weights");
  }

  // Helper to select status based on membership period
  function selectStatus(
    membershipId: string,
  ): "awaiting_payment" | "awaiting_approval" | "active" | "resigned" | "rejected" {
    const membership = insertedMemberships.find((m) => m.id === membershipId);
    if (!membership) return "active";

    const isPast = academicYearOf(membership.endTime) < currentYear;

    if (isPast) {
      // For past memberships, mostly resigned with small chance of rejected
      const random = Math.random();
      if (random < 0.05) return "rejected";
      return "resigned";
    } else {
      // For current/future memberships, use normal distribution
      const random = Math.random();
      if (random < 0.02) return "awaiting_approval";
      if (random < 0.03) return "awaiting_payment";
      if (random < 0.04) return "rejected";
      return "active";
    }
  }

  // Create members for each user
  const membersToInsert = [];
  for (const user of allUsers) {
    // Skip the root admin user
    if (user.id === rootUserId) continue;

    // 50% chance of 1 membership, 50% chance of 2 memberships
    const membershipCount = Math.random() < 0.5 ? 1 : 2;

    // First membership
    const firstMembershipId = selectWeightedMembership();
    membersToInsert.push({
      id: crypto.randomUUID(),
      userId: user.id,
      membershipId: firstMembershipId,
      status: selectStatus(firstMembershipId),
      stripeSessionId: null,
    });

    // Second membership (if applicable) - ensure it's different
    if (membershipCount === 2) {
      const secondMembershipId = selectWeightedMembership(firstMembershipId);
      membersToInsert.push({
        id: crypto.randomUUID(),
        userId: user.id,
        membershipId: secondMembershipId,
        status: selectStatus(secondMembershipId),
        stripeSessionId: null,
      });
    }
  }

  // Insert all members in batches
  const batchSize = 100;
  for (let i = 0; i < membersToInsert.length; i += batchSize) {
    const batch = membersToInsert.slice(i, i + batchSize);
    await db.insert(table.member).values(batch);
  }

  console.log(`Seeded ${membersToInsert.length} member records for ${allUsers.length - 1} users!`);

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
  const administration = [...board, ...regulars.slice(8), alumnus.id];
  await db
    .insert(table.groupAssignment)
    .values([
      ...board.map((userId) => ({ id: crypto.randomUUID(), groupId: hallitus, userId })),
      ...administration.map((userId) => ({ id: crypto.randomUUID(), groupId: hallinto, userId })),
    ]);

  await client.end();
} catch (e) {
  console.error("Seeding failed:", e);
  process.exit(1);
}
