import { inArray } from "drizzle-orm";
import * as table from "../../src/lib/server/db/schema";
import { hashClientSecret } from "../../src/lib/server/oidc/secret";
import { REDIRECT_URI } from "../helpers/oidc";
import { test as isolatedTest } from "./isolated-user";

export type OidcTestClient = { clientId: string; secret: string; name: string };

type OidcClientFixtures = {
  /**
   * Registers an OIDC client with a unique id that redirects to REDIRECT_URI. Deleted after the
   * test, which also deletes its consents and tokens.
   */
  createOidcClient: (values?: { scopes?: string[]; requireActiveMembership?: boolean }) => Promise<OidcTestClient>;
};

export const test = isolatedTest.extend<OidcClientFixtures>({
  createOidcClient: async ({ db }, use) => {
    const created: string[] = [];
    await use(async ({ scopes = ["openid"], requireActiveMembership = false } = {}) => {
      const id = crypto.randomUUID();
      const client = { clientId: `oidc-e2e-${id}`, secret: `sec_e2e_${id}`, name: `E2E App ${id.slice(0, 8)}` };
      await db.insert(table.oidcClient).values({
        clientId: client.clientId,
        name: client.name,
        clientSecret: hashClientSecret(client.secret),
        redirectUris: [REDIRECT_URI],
        scopes,
        requireActiveMembership,
      });
      created.push(client.clientId);
      return client;
    });
    if (created.length > 0) await db.delete(table.oidcClient).where(inArray(table.oidcClient.clientId, created));
  },
});

export { expect } from "@playwright/test";
