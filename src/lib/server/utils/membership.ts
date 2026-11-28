import type { Membership, MembershipType } from "#lib/server/db/schema.js";

/**
 * Get localized membership type name
 */
export function getMembershipName(
  membership: Membership & { membershipType: MembershipType },
  locale: "fi" | "en",
): string {
  const names = membership.membershipType.name;
  return names[locale] || names.fi || "Membership";
}
