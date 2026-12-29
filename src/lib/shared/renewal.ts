import type { MemberStatus } from "./enums.js";

/** Status filter value for the board's §8 round: active rows whose holder hasn't renewed */
export const NOT_RENEWED = "not_renewed";

/** One of a holder's member rows, as the renewal rule needs it. */
export type RenewalEntry = {
  id: string;
  status: MemberStatus;
  endTime: Date | null;
  /** Whether the membership type is sold; honorary and association types are added by hand */
  purchasable: boolean;
};

/** Statuses that count as renewed. A pending payment doesn't: it expires within a day. */
const RENEWED_STATUSES: ReadonlySet<MemberStatus> = new Set(["active", "awaiting_approval"]);

/**
 * Whether the board's §8 round must skip this row: the holder has another membership of any type,
 * active or awaiting approval, that runs past both this one's end and now, or holds a type the registry
 * doesn't sell. Honorary members owe no fee (§7), and those types aren't renewed through the registry.
 *
 * A later membership that has itself ended isn't a renewal: any active row keeps someone a member,
 * so an older active row is resigned along with the last one.
 */
export function isRenewedOrExempt(
  entry: RenewalEntry,
  holderEntries: readonly RenewalEntry[],
  now = new Date(),
): boolean {
  return holderEntries.some(
    (other) =>
      RENEWED_STATUSES.has(other.status) &&
      (!other.purchasable ||
        (other.id !== entry.id &&
          entry.endTime !== null &&
          other.endTime !== null &&
          other.endTime > entry.endTime &&
          other.endTime > now)),
  );
}

/** An active row whose period has ended, held by someone who hasn't renewed and owes the fee. */
export function isNotRenewed(entry: RenewalEntry, holderEntries: readonly RenewalEntry[], now = new Date()): boolean {
  return (
    entry.status === "active" &&
    entry.endTime !== null &&
    entry.endTime < now &&
    !isRenewedOrExempt(entry, holderEntries, now)
  );
}

/**
 * Whether the membership page lists an active row under past memberships as renewed: its period has
 * ended and a later membership of any type is active or awaiting approval. Display only; the row stays
 * active until the board's §8 round. A rejected renewal doesn't count, so the row moves back.
 */
export function isSupersededByRenewal(
  entry: Pick<RenewalEntry, "id" | "status" | "endTime">,
  holderEntries: readonly Pick<RenewalEntry, "id" | "status" | "endTime">[],
  now = new Date(),
): boolean {
  const { endTime } = entry;
  if (entry.status !== "active" || endTime === null || endTime >= now) return false;
  return holderEntries.some(
    (other) =>
      other.id !== entry.id && RENEWED_STATUSES.has(other.status) && other.endTime !== null && other.endTime > endTime,
  );
}
