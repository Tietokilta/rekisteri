import { eq, exists, sql } from "drizzle-orm";
import { db } from "#lib/server/db/index.js";
import { oidcClient } from "#lib/server/db/schema.js";
import { effectiveGroups } from "#lib/server/groups.js";
import { activeMembershipsAt } from "#lib/server/membership/status.js";

// Evaluate both requirements and the live registration in the same snapshot,
// even when the provider has cached the client.
export async function clientAccessDenial(userId: string, clientId: string) {
  const active = effectiveGroups(db, userId).as("active");
  const [client] = await db
    .select({
      requireActiveMembership: oidcClient.requireActiveMembership,
      requiredGroupIds: oidcClient.requiredGroupIds,
      matchingGroup: active.id,
      member: exists(activeMembershipsAt(db, new Date(), [userId])),
    })
    .from(oidcClient)
    .leftJoin(active, sql`${active.id} = any(${oidcClient.requiredGroupIds})`)
    .where(eq(oidcClient.clientId, clientId))
    .limit(1);
  if (!client) return "client";
  if (client.requiredGroupIds !== null && !client.matchingGroup) return "group";
  if (client.requireActiveMembership && !client.member) return "membership";
  return null;
}
