import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { and, eq } from "drizzle-orm";
import * as table from "../../src/lib/server/db/schema";
import { revokeClientAccess } from "../../src/lib/server/oidc/revoke";
import {
  authorize,
  createClient,
  decodeJwtPayload,
  exchangeCode,
  getTokens,
  refresh,
  startOidcTestServer,
  userinfo,
  type OidcTestServer,
} from "../utils/oidc";

// Code reuse, refresh tokens and revoking an app's access, over the provider's HTTP endpoints.

const SECRET = "tokens-secret";
// offline_access is only granted when the user is asked for consent (OIDC Core §11)
const OFFLINE = { scope: "openid offline_access", params: { prompt: "consent" } };

describe("OIDC tokens", () => {
  let server: OidcTestServer;

  async function createUser() {
    const id = crypto.randomUUID();
    await server.db.insert(table.user).values({ id, email: `${id}@example.com` });
    return id;
  }

  async function newClient() {
    const clientId = `client-${crypto.randomUUID()}`;
    await createClient(server.db, { clientId, secret: SECRET, scopes: ["openid", "profile", "offline_access"] });
    return clientId;
  }

  async function offlineTokens(clientId: string, userId: string) {
    const tokens = await getTokens(server, { clientId, userId, secret: SECRET, ...OFFLINE });
    expect(typeof tokens.refresh_token).toBe("string");
    return { ...tokens, refresh_token: tokens.refresh_token ?? "" };
  }

  async function refreshStatus(clientId: string, refreshToken: string) {
    const res = await refresh(server, { clientId, secret: SECRET, refreshToken });
    return { status: res.status, body: await res.json() };
  }

  beforeAll(async () => {
    server = await startOidcTestServer();
  }, 120_000);

  afterAll(async () => {
    await server?.stop();
  });

  it("rejects a reused code and revokes the tokens it produced", async () => {
    const [userId, clientId] = await Promise.all([createUser(), newClient()]);
    const { location, pkce } = await authorize(server, { clientId, userId, scope: "openid" });
    const exchange = () =>
      exchangeCode(server, {
        clientId,
        secret: SECRET,
        code: location.searchParams.get("code") ?? "",
        verifier: pkce.verifier,
      });

    const first = await exchange();
    expect(first.status).toBe(200);
    const { access_token: accessToken } = await first.json();
    expect((await userinfo(server, accessToken)).status).toBe(200);

    const reuse = await exchange();
    expect(reuse.status).toBe(400);
    expect((await reuse.json()).error).toBe("invalid_grant");
    expect((await userinfo(server, accessToken)).status).toBe(401);
  });

  it("issues a refresh token for offline_access, and refreshing gives a new ID token", async () => {
    const [userId, clientId] = await Promise.all([createUser(), newClient()]);
    const tokens = await offlineTokens(clientId, userId);

    const refreshed = await refreshStatus(clientId, tokens.refresh_token);
    expect(refreshed.status).toBe(200);
    expect(refreshed.body).toMatchObject({ token_type: "Bearer", scope: "openid offline_access" });
    expect(decodeJwtPayload(refreshed.body.id_token)).toMatchObject({ sub: userId, aud: clientId });
    expect((await userinfo(server, refreshed.body.access_token)).claims.sub).toBe(userId);
  });

  it("keeps the refresh token working after the user logs out of Rekisteri", async () => {
    const [userId, clientId] = await Promise.all([createUser(), newClient()]);
    const tokens = await offlineTokens(clientId, userId);

    await server.db.delete(table.session).where(eq(table.session.userId, userId));
    expect((await refreshStatus(clientId, tokens.refresh_token)).status).toBe(200);
  });

  it("revokeClientAccess ends the app's tokens and consent and leaves other apps and users alone", async () => {
    const [userId, otherUserId, clientId, otherClientId] = await Promise.all([
      createUser(),
      createUser(),
      newClient(),
      newClient(),
    ]);
    const revoked = await offlineTokens(clientId, userId);
    const otherApp = await offlineTokens(otherClientId, userId);
    const otherUser = await offlineTokens(clientId, otherUserId);

    await revokeClientAccess(server.db, userId, clientId);

    const consent = await server.db
      .select()
      .from(table.oidcConsent)
      .where(and(eq(table.oidcConsent.userId, userId), eq(table.oidcConsent.clientId, clientId)));
    expect(consent).toHaveLength(0);
    const refreshed = await refreshStatus(clientId, revoked.refresh_token);
    expect(refreshed).toMatchObject({ status: 400, body: { error: "invalid_grant" } });
    expect((await userinfo(server, revoked.access_token)).status).toBe(401);

    expect((await refreshStatus(otherClientId, otherApp.refresh_token)).status).toBe(200);
    expect((await refreshStatus(clientId, otherUser.refresh_token)).status).toBe(200);
  });
});
