import { inArray } from "drizzle-orm";
import type { db } from "#lib/server/db/index.js";
import * as table from "#lib/server/db/schema.js";
import type { MemberStatus } from "#lib/shared/enums.js";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/** The status changes that a payment can cause */
export const MEMBER_DECISIONS = {
  confirmPayment: { from: ["awaiting_payment"], to: "awaiting_approval" },
  renewByPayment: { from: ["awaiting_payment"], to: "active" },
  /** The checkout expired or its payment failed */
  failCheckout: { from: ["awaiting_payment"], to: "rejected" },
} as const satisfies Record<string, { from: readonly MemberStatus[]; to: MemberStatus }>;

type MemberDecision = keyof typeof MEMBER_DECISIONS;

/** Locks the members until the transaction ends. Ordered, so overlapping calls cannot deadlock. */
export function lockMembers(tx: Tx, memberIds: string[]) {
  return tx
    .select()
    .from(table.member)
    .where(inArray(table.member.id, memberIds))
    .orderBy(table.member.id)
    .for("update");
}

/**
 * Changes the members' status. Members whose current status doesn't allow the decision are left alone. `changed` holds the rows as they were before, for the audit entry that the
 * caller writes in the same transaction.
 */
export async function decideMembers(tx: Tx, memberIds: string[], decision: MemberDecision) {
  const { from, to } = MEMBER_DECISIONS[decision];
  const allowed: ReadonlySet<MemberStatus> = new Set(from);
  const found = await lockMembers(tx, memberIds);
  const changed = found.filter((member) => allowed.has(member.status));
  if (changed.length > 0) {
    await tx
      .update(table.member)
      .set({ status: to })
      .where(
        inArray(
          table.member.id,
          changed.map((member) => member.id),
        ),
      );
  }
  return { found, changed };
}
