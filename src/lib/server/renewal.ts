import { eq, inArray, or } from "drizzle-orm";
import type { PostgresJsDatabase, PostgresJsTransaction } from "drizzle-orm/postgres-js";
import type { Schema } from "#lib/server/db/index.js";
import * as table from "#lib/server/db/schema.js";
import { isRenewedOrExempt } from "#lib/shared/renewal.js";

type Executor = PostgresJsDatabase<Schema> | PostgresJsTransaction<Schema>;

/** Of these member rows, the ones the board's §8 round must skip (see isRenewedOrExempt). */
export async function findRenewedOrExemptMemberIds(
  executor: Executor,
  memberIds: string[],
  now = new Date(),
): Promise<Set<string>> {
  if (memberIds.length === 0) return new Set();

  const requested = inArray(table.member.id, memberIds);

  // Every row of every holder in the request, so renewals on rows that weren't sent count too
  const rows = await executor
    .select({
      id: table.member.id,
      userId: table.member.userId,
      organizationName: table.member.organizationName,
      status: table.member.status,
      endTime: table.membership.endTime,
      purchasable: table.membershipType.purchasable,
    })
    .from(table.member)
    .innerJoin(table.membership, eq(table.member.membershipId, table.membership.id))
    .innerJoin(table.membershipType, eq(table.membership.membershipTypeId, table.membershipType.id))
    .where(
      or(
        inArray(
          table.member.userId,
          executor.select({ userId: table.member.userId }).from(table.member).where(requested),
        ),
        inArray(
          table.member.organizationName,
          executor.select({ organizationName: table.member.organizationName }).from(table.member).where(requested),
        ),
      ),
    );

  const holderOf = (row: (typeof rows)[number]) => row.userId ?? `org:${row.organizationName}`;
  const byHolder = Map.groupBy(rows, holderOf);
  const requestedIds = new Set(memberIds);
  return new Set(
    rows
      .filter((row) => requestedIds.has(row.id) && isRenewedOrExempt(row, byHolder.get(holderOf(row)) ?? [], now))
      .map((row) => row.id),
  );
}
