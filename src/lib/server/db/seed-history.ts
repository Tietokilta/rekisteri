/* eslint-disable @typescript-eslint/no-non-null-assertion */
import { seed } from "drizzle-seed";
import { ne } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import * as table from "./schema";

/**
 * Seeds people with years of membership history, as production has, so slow queries and pages show
 * up locally and in CI before they reach admins. Each year a cohort of students joins and renews
 * until they graduate or drop out, and a few stay on as supporting members.
 *
 * About 1,000 people pay each year. Seven years of history, the most production keeps, gives about
 * 2,300 accounts and 6,700 member rows. The numbers come from the guild's yearly intake rather than a
 * database dump; adjust them here when real counts are known.
 */

type Track = {
  /** People starting their studies each year */
  intake: number;
  /** Share of the intake that joins the guild */
  joinRate: number;
  membershipTypeId: string;
  /** Chance to renew for each following year, until the list runs out */
  renewal: number[];
  /** Share that verifies an aalto.fi address */
  aaltoEmailRate: number;
};

const TRACKS: Track[] = [
  // Bachelor's students, most of whom join and stay through their master's
  {
    intake: 140,
    joinRate: 0.9,
    membershipTypeId: "varsinainen-jasen",
    renewal: [0.95, 0.95, 0.93, 0.88, 0.8, 0.65, 0.45, 0.3],
    aaltoEmailRate: 0.6,
  },
  // International and master's students, fewer of whom join, for two years or so
  {
    intake: 200,
    joinRate: 0.3,
    membershipTypeId: "varsinainen-jasen",
    renewal: [0.85, 0.55, 0.25],
    aaltoEmailRate: 0.6,
  },
  // External members from other guilds and universities
  {
    intake: 25,
    joinRate: 1,
    membershipTypeId: "ulkojasen",
    renewal: [0.65, 0.6, 0.5, 0.4],
    aaltoEmailRate: 0,
  },
];

/** Long enough for everyone who started before the recorded years to have left */
const WARMUP_YEARS = 12;
/** Share of students who stay on as supporting members after their studies */
const SUPPORTING_RATE = 0.08;
const SUPPORTING_RENEWAL = 0.7;
/** Accounts that signed in but never bought a membership, as a share of members */
const NON_MEMBER_RATE = 0.04;
const AALTO_EMAIL_MONTHS = 6;

/** Fixed so every run seeds the same people, which keeps measurements comparable */
function createRandom(seedValue: number) {
  let state = seedValue;
  return () => {
    state = (state + 0x6d_2b_79_f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

type Person = { periods: { membershipTypeId: string; year: number }[]; aaltoEmail: boolean };

function simulatePeople(currentYear: number, years: number, random: () => number) {
  const people: Person[] = [];
  // Earlier cohorts are simulated too, so the first recorded year already has older students
  const firstYear = currentYear - years + 1;
  for (let startYear = firstYear - WARMUP_YEARS; startYear <= currentYear; startYear++) {
    for (const track of TRACKS) {
      for (let i = 0; i < track.intake; i++) {
        if (random() >= track.joinRate) continue;
        const periods = [{ membershipTypeId: track.membershipTypeId, year: startYear }];
        let graduated = true;
        for (const chance of track.renewal) {
          const year = startYear + periods.length;
          if (year > currentYear) {
            graduated = false;
            break;
          }
          if (random() >= chance) break;
          periods.push({ membershipTypeId: track.membershipTypeId, year });
        }
        if (graduated && track.membershipTypeId === "varsinainen-jasen" && random() < SUPPORTING_RATE) {
          for (let year = periods.at(-1)!.year + 1; year <= currentYear; year++) {
            periods.push({ membershipTypeId: "kannatusjasen", year });
            if (random() >= SUPPORTING_RENEWAL) break;
          }
        }
        const recorded = periods.filter((period) => period.year >= firstYear);
        const aaltoEmail = random() < track.aaltoEmailRate;
        if (recorded.length > 0) people.push({ periods: recorded, aaltoEmail });
      }
    }
  }
  return people;
}

function addMonths(date: Date, months: number) {
  const result = new Date(date);
  result.setMonth(result.getMonth() + months);
  return result;
}

export async function seedMemberHistory(
  db: PostgresJsDatabase,
  { currentYear, years }: { currentYear: number; years: number },
) {
  const random = createRandom(20_260_801);
  const people = simulatePeople(currentYear, years, random);
  const nonMembers = Math.round(people.length * NON_MEMBER_RATE);

  // Fee periods that the standard seed doesn't create, without Stripe prices like imported ones
  const existing = await db
    .select({ id: table.membership.id, typeId: table.membership.membershipTypeId, start: table.membership.startTime })
    .from(table.membership);
  const periodIds = new Map(existing.map((m) => [`${m.typeId}:${m.start.getFullYear()}`, m.id]));
  const missing = new Map<string, typeof table.membership.$inferInsert>();
  for (const { membershipTypeId, year } of people.flatMap((p) => p.periods)) {
    const key = `${membershipTypeId}:${year}`;
    if (periodIds.has(key) || missing.has(key)) continue;
    missing.set(key, {
      id: crypto.randomUUID(),
      membershipTypeId,
      stripePriceId: null,
      startTime: new Date(`${year}-08-01`),
      endTime: new Date(`${year + 1}-07-31`),
      requiresStudentVerification: membershipTypeId === "varsinainen-jasen",
    });
  }
  if (missing.size > 0) await db.insert(table.membership).values([...missing.values()]);
  for (const [key, membership] of missing) periodIds.set(key, membership.id);

  await seed(db, { user: table.user }, { count: people.length + nonMembers, seed: 1, version: "2" }).refine((f) => ({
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
  const users = await db
    .select({ id: table.user.id, firstNames: table.user.firstNames, lastName: table.user.lastName })
    .from(table.user)
    .where(ne(table.user.adminRole, "admin"))
    .orderBy(table.user.id);

  // Signups spread over the first two months of the year, but never past the moment the seed runs
  const now = Date.now();
  const signupDate = (year: number) => new Date(Math.min(Date.UTC(year, 7, 1 + Math.floor(random() * 60)), now));

  const members: (typeof table.member.$inferInsert)[] = [];
  const secondaryEmails: (typeof table.secondaryEmail.$inferInsert)[] = [];
  people.forEach((person, index) => {
    const user = users[index]!;
    const lastYear = person.periods.at(-1)!.year;
    // Membership lasts until the yearly §8 round deems those who didn't renew resigned
    const resigned = lastYear < currentYear - 1;
    for (const { membershipTypeId, year } of person.periods) {
      const roll = random();
      const pending = year === currentYear && !resigned;
      members.push({
        id: crypto.randomUUID(),
        userId: user.id,
        membershipId: periodIds.get(`${membershipTypeId}:${year}`)!,
        status: resigned
          ? "resigned"
          : pending && roll < 0.02
            ? "awaiting_approval"
            : pending && roll < 0.03
              ? "awaiting_payment"
              : "active",
        createdAt: signupDate(year),
      });
    }
    if (person.aaltoEmail) {
      const verifiedAt = signupDate(lastYear);
      const name = `${user.firstNames ?? "x"}.${user.lastName ?? "x"}`.toLowerCase().replaceAll(/[^a-z.]/g, "");
      const email = `${name}${index}@aalto.fi`;
      secondaryEmails.push({
        id: crypto.randomUUID(),
        userId: user.id,
        email,
        domain: "aalto.fi",
        verifiedAt,
        expiresAt: addMonths(verifiedAt, AALTO_EMAIL_MONTHS),
      });
    }
  });

  for (let i = 0; i < members.length; i += 1000) await db.insert(table.member).values(members.slice(i, i + 1000));
  for (let i = 0; i < secondaryEmails.length; i += 1000) {
    await db.insert(table.secondaryEmail).values(secondaryEmails.slice(i, i + 1000));
  }

  const paying = (year: number) => people.filter((p) => p.periods.some((period) => period.year === year)).length;
  console.log(
    `Seeded ${years} years of history: ${users.length} users, ${members.length} member rows, ` +
      `${secondaryEmails.length} aalto.fi addresses, ${paying(currentYear - 1)} paying members last year`,
  );
}
