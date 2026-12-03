import type { MemberStatus } from "./enums.js";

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
 * active or awaiting approval, that runs past this one's end, or holds a type the registry doesn't sell.
 * Honorary members owe no fee (§7), and those types aren't renewed through the registry.
 */
export function isRenewedOrExempt(entry: RenewalEntry, holderEntries: readonly RenewalEntry[]): boolean {
  return holderEntries.some(
    (other) =>
      RENEWED_STATUSES.has(other.status) &&
      (!other.purchasable ||
        (other.id !== entry.id && entry.endTime !== null && other.endTime !== null && other.endTime > entry.endTime)),
  );
}

/** An active row whose period has ended, held by someone who hasn't renewed and owes the fee. */
export function isNotRenewed(entry: RenewalEntry, holderEntries: readonly RenewalEntry[], now = new Date()): boolean {
  return (
    entry.status === "active" &&
    entry.endTime !== null &&
    entry.endTime < now &&
    !isRenewedOrExempt(entry, holderEntries)
  );
}
