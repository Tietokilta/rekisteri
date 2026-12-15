import { and, eq, sql } from "drizzle-orm";
import { db } from "#lib/server/db/index.js";
import { oidcClient, oidcConsent } from "#lib/server/db/schema.js";
import { effectiveGroups } from "#lib/server/groups.js";

// Read the live allowlist, consent and assignments in one snapshot. An assignment
// made after sharing ends must never be combined with the old allowlist.
export async function groupDisclosure(userId: string, clientId: string) {
  const active = effectiveGroups(db, userId).as("active");
  const rows = await db
    .select({
      scopes: oidcClient.scopes,
      shared: oidcClient.sharedGroupIds,
      approved: oidcConsent.approvedGroupIds,
      consentedScopes: oidcConsent.scopes,
      id: active.id,
      slug: active.slug,
    })
    .from(oidcClient)
    .leftJoin(oidcConsent, and(eq(oidcConsent.clientId, oidcClient.clientId), eq(oidcConsent.userId, userId)))
    .leftJoin(active, sql`${active.id} = any(${oidcClient.sharedGroupIds})`)
    .where(eq(oidcClient.clientId, clientId))
    .orderBy(active.slug);
  const policy = rows[0];
  if (!policy?.scopes.includes("groups")) return;
  const approved = policy.consentedScopes?.includes("groups") ? policy.approved : null;
  const needsConsent = !approved || policy.shared.some((id) => !approved.includes(id));
  const groups = rows.flatMap(({ id, slug }) => (id && slug && approved?.includes(id) ? [slug] : []));
  return { groups, needsConsent };
}
