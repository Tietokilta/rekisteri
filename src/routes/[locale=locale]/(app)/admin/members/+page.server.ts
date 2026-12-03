import { error } from "@sveltejs/kit";
import type { PageServerLoad } from "./$types";
import { db } from "#lib/server/db/index.js";
import * as table from "#lib/server/db/schema.js";
import { asc, desc, eq, sql } from "drizzle-orm";
import type { NonEmptyArray } from "#lib/utils.js";
import { userHasAdminAccess, userHasAdminWriteAccess } from "#lib/server/auth/admin.js";
import { findMergeSuggestions } from "#lib/server/merge-suggestions.js";

/** Accounts in an open merge suggestion where only one account holds this period's membership. */
async function loadRenewalCheckUserIds() {
  const suggestions = await findMergeSuggestions(db);
  return suggestions.flatMap((s) => (s.blocksRenewal ? [s.primaryUserId, s.secondaryUserId] : []));
}

async function loadMembers() {
  const subQuery = db
    .select({
      id: table.member.id,
      userId: table.member.userId,
      organizationName: table.member.organizationName,
      membershipId: table.member.membershipId,
      status: table.member.status,
      stripeSessionId: table.member.stripeSessionId,
      description: table.member.description,
      createdAt: table.member.createdAt,
      updatedAt: table.member.updatedAt,
      email: table.user.email,
      firstNames: table.user.firstNames,
      lastName: table.user.lastName,
      preferredName: table.user.preferredName,
      homeMunicipality: table.user.homeMunicipality,
      preferredLanguage: table.user.preferredLanguage,
      isAllowedEmails: table.user.isAllowedEmails,
      membershipTypeId: table.membership.membershipTypeId,
      membershipTypeName: table.membershipType.name,
      membershipStripePriceId: table.membership.stripePriceId,
      membershipStartTime: table.membership.startTime,
      membershipEndTime: table.membership.endTime,
      secondaryEmails: sql<string[]>`COALESCE(
        (
          SELECT array_agg(${table.secondaryEmail.email})
          FROM ${table.secondaryEmail}
          WHERE ${table.secondaryEmail.userId} = ${table.user.id}
            AND ${table.secondaryEmail.verifiedAt} IS NOT NULL
        ),
        ARRAY[]::text[]
      )`.as("secondaryEmails"),
    })
    .from(table.member)
    .leftJoin(table.user, eq(table.member.userId, table.user.id))
    .leftJoin(table.membership, eq(table.member.membershipId, table.membership.id))
    .leftJoin(table.membershipType, eq(table.membership.membershipTypeId, table.membershipType.id))
    .as("subQuery");

  const allMembers = await db.select().from(subQuery).orderBy(asc(subQuery.firstNames), asc(subQuery.lastName));

  // Group memberships by user (or by member id for association members without a user)
  const userMembershipsMap = new Map<string, NonEmptyArray<(typeof allMembers)[number]>>();
  for (const member of allMembers) {
    const groupKey = member.userId ?? member.organizationName ?? member.id;
    if (userMembershipsMap.has(groupKey)) {
      const userMemberships = userMembershipsMap.get(groupKey);
      if (userMemberships) {
        userMemberships.push(member);
      }
    } else {
      userMembershipsMap.set(groupKey, [member]);
    }
  }

  // Convert to array with primary membership (most recent active/pending, then by date)
  const members = Array.from(userMembershipsMap.values(), (userMembers) => {
    // Sort by: active/awaiting first, then by start date desc
    const sorted = userMembers.toSorted((a, b) => {
      const aIsActive = a.status === "active" || a.status === "awaiting_approval" || a.status === "awaiting_payment";
      const bIsActive = b.status === "active" || b.status === "awaiting_approval" || b.status === "awaiting_payment";

      if (aIsActive && !bIsActive) return -1;
      if (!aIsActive && bIsActive) return 1;

      // Sort by start date descending (most recent first)
      return (b.membershipStartTime?.getTime() ?? 0) - (a.membershipStartTime?.getTime() ?? 0);
    }) as NonEmptyArray<(typeof userMembers)[number]>;

    // Return primary membership with all memberships attached
    const primary = sorted[0];
    return {
      ...primary,
      allMemberships: sorted,
      membershipCount: sorted.length,
    };
  }).toSorted((a, b) => {
    // Sort by display name: firstNames+lastName for persons, organizationName for associations
    const aName = a.firstNames ?? a.organizationName ?? "";
    const bName = b.firstNames ?? b.organizationName ?? "";
    const nameCompare = aName.toLowerCase().localeCompare(bName.toLowerCase());
    if (nameCompare !== 0) return nameCompare;

    const aLast = (a.lastName ?? "").toLowerCase();
    const bLast = (b.lastName ?? "").toLowerCase();
    return aLast.localeCompare(bLast);
  });

  return members;
}

export const load: PageServerLoad = async (event) => {
  if (!event.locals.session || !userHasAdminAccess(event.locals.user)) {
    return error(404, "Not found");
  }

  // Await filter/dropdown data (fast queries, needed for immediate UI)
  const [membershipTypes, memberships, availableMemberships] = await Promise.all([
    db
      .select()
      .from(table.membershipType)
      .orderBy(asc(sql`${table.membershipType.name}->>'fi'`)),

    db
      .select({
        startTime: table.membership.startTime,
        endTime: table.membership.endTime,
      })
      .from(table.membership),

    db
      .select({
        id: table.membership.id,
        membershipTypeId: table.membership.membershipTypeId,
        membershipTypeName: table.membershipType.name,
        stripePriceId: table.membership.stripePriceId,
        startTime: table.membership.startTime,
        endTime: table.membership.endTime,
      })
      .from(table.membership)
      .innerJoin(table.membershipType, eq(table.membership.membershipTypeId, table.membershipType.id))
      .orderBy(desc(table.membership.startTime)),
  ]);

  const years = Array.from(
    new Set(memberships.flatMap((m) => [m.startTime.getFullYear(), m.endTime.getFullYear()])),
  ).toSorted((a, b) => b - a);

  return {
    // Not awaited — streamed to client, triggers svelte:boundary pending state
    members: loadMembers(),
    // Merge suggestions are for admins who can merge, like on the users page
    renewalCheckUserIds: userHasAdminWriteAccess(event.locals.user) ? loadRenewalCheckUserIds() : Promise.resolve([]),
    membershipTypes,
    years,
    availableMemberships,
  };
};
