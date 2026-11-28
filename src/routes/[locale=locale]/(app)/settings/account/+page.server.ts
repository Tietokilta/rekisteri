import { redirect } from "@sveltejs/kit";
import { eq } from "drizzle-orm";
import type { PageServerLoad } from "./$types";
import { signInHref } from "#lib/server/auth/sign-in-next.js";
import { getUserSecondaryEmails } from "#lib/server/auth/secondary-email.js";
import { getUserPasskeys } from "#lib/server/auth/passkey.js";
import { countOtherSessions } from "#lib/server/auth/session.js";
import { db } from "#lib/server/db/index.js";
import { oidcConsent, oidcClient } from "#lib/server/db/schema.js";
import { env } from "#lib/server/env.js";

export const load: PageServerLoad = async (event) => {
  const { user, session } = event.locals;
  if (!user || !session) {
    redirect(302, signInHref(event));
  }

  const [emails, passkeys, otherSessions, grants] = await Promise.all([
    getUserSecondaryEmails(user.id),
    getUserPasskeys(user.id),
    countOtherSessions(user.id, session.id),
    env.OIDC_ENABLED
      ? db
          .select({
            id: oidcConsent.id,
            clientId: oidcConsent.clientId,
            clientName: oidcClient.name,
            grantedScopes: oidcConsent.scopes,
            createdAt: oidcConsent.createdAt,
          })
          .from(oidcConsent)
          .innerJoin(oidcClient, eq(oidcConsent.clientId, oidcClient.clientId))
          .where(eq(oidcConsent.userId, user.id))
      : [],
  ]);

  return {
    primaryEmail: user.email,
    emails,
    passkeys: passkeys.map((passkey) => ({
      id: passkey.id,
      deviceName: passkey.deviceName,
      backedUp: passkey.backedUp,
      transports: passkey.transports,
      createdAt: passkey.createdAt,
      lastUsedAt: passkey.lastUsedAt,
    })),
    otherSessions,
    grants,
  };
};
