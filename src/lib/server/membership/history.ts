import { asc, eq, inArray } from "drizzle-orm";
import type { PostgresJsDatabase, PostgresJsTransaction } from "drizzle-orm/postgres-js";
import type { Schema } from "#lib/server/db/index.js";
import * as table from "#lib/server/db/schema.js";
import type { MembershipHistoryEntry } from "#lib/shared/membership-years.js";

type Executor = PostgresJsDatabase<Schema> | PostgresJsTransaction<Schema>;

/** Every member row of the given users, oldest first, keyed by user ID. */
export async function getMembershipHistory(
  executor: Executor,
  userIds: string[],
): Promise<Map<string, MembershipHistoryEntry[]>> {
  const history = new Map<string, MembershipHistoryEntry[]>(userIds.map((id) => [id, []]));
  if (!userIds.length) return history;
  const rows = await executor
    .select({
      userId: table.member.userId,
      memberId: table.member.id,
      membershipId: table.member.membershipId,
      membershipTypeId: table.membership.membershipTypeId,
      membershipTypeName: table.membershipType.name,
      status: table.member.status,
      startTime: table.membership.startTime,
      endTime: table.membership.endTime,
    })
    .from(table.member)
    .innerJoin(table.membership, eq(table.member.membershipId, table.membership.id))
    .innerJoin(table.membershipType, eq(table.membership.membershipTypeId, table.membershipType.id))
    .where(inArray(table.member.userId, userIds))
    .orderBy(asc(table.membership.startTime), asc(table.member.createdAt));
  for (const { userId, ...entry } of rows) {
    if (userId) history.get(userId)?.push(entry);
  }
  return history;
}
