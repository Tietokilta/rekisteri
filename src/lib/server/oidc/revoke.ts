import { and, eq } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import * as table from "#lib/server/db/schema.js";
import type { relations } from "#lib/server/db/relations.js";

/**
 * Ends a user's access to an app: their consent (cascading to the grants and tokens linked to it)
 * and any remaining tokens for this user and app, together. The app asks for consent again next time.
 */
export async function revokeClientAccess(db: PostgresJsDatabase<typeof relations>, userId: string, clientId: string) {
  await db.transaction(async (tx) => {
    await tx
      .delete(table.oidcConsent)
      .where(and(eq(table.oidcConsent.userId, userId), eq(table.oidcConsent.clientId, clientId)));
    await tx
      .delete(table.oidcEntity)
      .where(and(eq(table.oidcEntity.userId, userId), eq(table.oidcEntity.clientId, clientId)));
  });
}
