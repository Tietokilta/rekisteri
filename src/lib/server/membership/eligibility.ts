import { and, eq, gt, gte, inArray, isNotNull, max } from "drizzle-orm";
import type { PostgresJsDatabase, PostgresJsTransaction } from "drizzle-orm/postgres-js";
import type { Schema } from "#lib/server/db/index.js";
import * as table from "#lib/server/db/schema.js";
import { BLOCKING_MEMBER_STATUSES } from "#lib/shared/enums.js";

type Executor = PostgresJsDatabase<Schema> | PostgresJsTransaction<Schema>;

/**
 * When the user's latest blocking membership (active or awaiting approval or payment) ends, or null if
 * they have none. Resigned and rejected memberships don't block, so those periods can be bought again.
 */
export async function latestBlockingEndTime(executor: Executor, userId: string): Promise<Date | null> {
  const [row] = await executor
    .select({ endTime: max(table.membership.endTime) })
    .from(table.member)
    .innerJoin(table.membership, eq(table.member.membershipId, table.membership.id))
    .where(and(eq(table.member.userId, userId), inArray(table.member.status, [...BLOCKING_MEMBER_STATUSES])));
  return row?.endTime ?? null;
}

/** A membership can be bought only if it starts once the user's latest blocking membership has ended. */
export function startsAfterBlockingMemberships(startTime: Date, latestBlockingEnd: Date | null): boolean {
  return latestBlockingEnd === null || startTime >= latestBlockingEnd;
}

/**
 * Memberships the user can buy now: not yet ended, starting after their blocking memberships, with a
 * Stripe price, and of a purchasable type.
 */
export async function getPurchasableMemberships(executor: Executor, userId: string | null, now = new Date()) {
  // The public catalogue has no account to check for overlapping periods yet.
  const latestEnd = userId === null ? null : await latestBlockingEndTime(executor, userId);
  const rows = await executor
    .select()
    .from(table.membership)
    .innerJoin(table.membershipType, eq(table.membership.membershipTypeId, table.membershipType.id))
    .where(
      and(
        gt(table.membership.endTime, now),
        latestEnd ? gte(table.membership.startTime, latestEnd) : undefined,
        isNotNull(table.membership.stripePriceId),
        eq(table.membershipType.purchasable, true),
      ),
    );
  return rows.map((r) => ({ ...r.membership, membershipType: r.membership_type }));
}
