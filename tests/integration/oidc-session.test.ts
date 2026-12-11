import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { eq } from "drizzle-orm";
import * as table from "../../src/lib/server/db/schema";
import {
  REDIRECT_URI,
  authorize,
  createClient,
  exchangeCode,
  interactionAt,
  signIn,
  startAuthorization,
  userinfo,
  type OidcTestServer,
  startOidcTestServer,
} from "../utils/oidc";

// When the provider may reuse its own session (the `_session` cookie) to sign the user in to an app
// without the login page, and when it must send them back to it. See the interaction policy checks
// in src/lib/server/oidc/provider.ts.

const SECRET = "session-secret";
const DAY = 86_400_000;

describe("OIDC provider session", () => {
  let server: OidcTestServer;
  let membershipTypeId: string;

  async function createUser() {
    const id = crypto.randomUUID();
    await server.db.insert(table.user).values({ id, email: `${id}@example.com` });
    return id;
  }

  async function newClient(requireActiveMembership = false) {
    const clientId = `client-${crypto.randomUUID()}`;
    await createClient(server.db, { clientId, secret: SECRET, scopes: ["openid"], requireActiveMembership });
    return clientId;
  }

  async function addMembership(
    userId: string,
    start: Date,
    end: Date,
    status: (typeof table.member.$inferInsert)["status"] = "active",
  ) {
    const membershipId = crypto.randomUUID();
    await server.db
      .insert(table.membership)
      .values({ id: membershipId, membershipTypeId, startTime: start, endTime: end });
    // Set createdAt from JS (ms precision) so it never exceeds new Date() within the same millisecond
    await server.db
      .insert(table.member)
      .values({ id: crypto.randomUUID(), userId, membershipId, status, createdAt: new Date() });
  }

  function isCallback(location: URL) {
    return location.origin + location.pathname === REDIRECT_URI && location.searchParams.has("code");
  }

  /** The login prompt reasons that sent the browser to the login page at `location`. */
  async function loginReasons(location: URL) {
    expect(location.pathname).toMatch(/^\/oidc\/login\//);
    const interaction = await interactionAt(server, location);
    return interaction?.prompt.name === "login" ? interaction.prompt.reasons : [];
  }

  beforeAll(async () => {
    server = await startOidcTestServer();
    membershipTypeId = crypto.randomUUID();
    await server.db.insert(table.membershipType).values({ id: membershipTypeId, name: { fi: "Jäsen", en: "Member" } });
  }, 120_000);

  afterAll(async () => {
    await server?.stop();
  });

  describe("follows the Rekisteri session", () => {
    it("skips the login page while the Rekisteri session is valid", async () => {
      const [userId, clientId] = await Promise.all([createUser(), newClient()]);
      const { jar } = await authorize(server, { clientId, userId, scope: "openid" });
      expect(jar.has("_session")).toBe(true);

      const { location } = await startAuthorization(server, jar, { clientId, scope: "openid" });
      expect(isCallback(location)).toBe(true);
    });

    it.for([
      { case: "logging out of Rekisteri", keepCookie: false },
      { case: "the Rekisteri session being revoked", keepCookie: true },
    ])("requires logging in again after $case", async ({ keepCookie }) => {
      const [userId, clientId] = await Promise.all([createUser(), newClient()]);
      const { jar } = await authorize(server, { clientId, userId, scope: "openid" });

      // The provider's own _session cookie stays in the browser
      await server.db.delete(table.session).where(eq(table.session.userId, userId));
      if (!keepCookie) jar.delete("auth-session");

      const { location } = await startAuthorization(server, jar, { clientId, scope: "openid" });
      expect(await loginReasons(location)).toContain("rekisteri_session");
    });

    it("doesn't reuse the previous user's provider session for another user's Rekisteri session", async () => {
      const [userId, otherUserId, clientId] = await Promise.all([createUser(), createUser(), newClient()]);
      const { jar } = await authorize(server, { clientId, userId, scope: "openid" });

      // Someone else signs in to Rekisteri in the same browser
      await signIn(server.db, otherUserId, jar);
      const { location } = await startAuthorization(server, jar, { clientId, scope: "openid" });
      expect(await loginReasons(location)).toContain("rekisteri_session");
    });

    it("lets another user complete a flow hinted at the previous user", async () => {
      const [userId, otherUserId, clientId] = await Promise.all([createUser(), createUser(), newClient()]);
      const first = await authorize(server, { clientId, userId, scope: "openid" });
      const tokens = await exchangeCode(server, {
        clientId,
        secret: SECRET,
        code: first.location.searchParams.get("code") ?? "",
        verifier: first.pkce.verifier,
      });
      const { id_token: idToken } = await tokens.json();

      // The other user approves in the same browser. Resuming logs the previous user's provider
      // session out, which revokes its grant; that used to delete this interaction too, ending on
      // the provider's error page instead of the app.
      const { location } = await authorize(server, {
        clientId,
        userId: otherUserId,
        scope: "openid",
        jar: first.jar,
        params: { id_token_hint: idToken },
      });
      expect(location.origin + location.pathname).toBe(REDIRECT_URI);
    });
  });

  describe("members-only clients", () => {
    it("stops the member's code, tokens and later sign-ins once the membership ends", async () => {
      const [userId, clientId] = await Promise.all([createUser(), newClient(true)]);
      await addMembership(userId, new Date(Date.now() - DAY), new Date(Date.now() + DAY));

      const first = await authorize(server, { clientId, userId, scope: "openid" });
      const exchanged = await exchangeCode(server, {
        clientId,
        secret: SECRET,
        code: first.location.searchParams.get("code") ?? "",
        verifier: first.pkce.verifier,
      });
      expect(exchanged.status).toBe(200);
      const { access_token: accessToken } = await exchanged.json();
      expect((await userinfo(server, accessToken)).status).toBe(200);

      // While a member, the provider session signs them in again without the login page
      const second = await startAuthorization(server, first.jar, { clientId, scope: "openid" });
      expect(isCallback(second.location)).toBe(true);

      // The membership ends; the provider session and grant are still there
      await server.db.delete(table.member).where(eq(table.member.userId, userId));

      const lateExchange = await exchangeCode(server, {
        clientId,
        secret: SECRET,
        code: second.location.searchParams.get("code") ?? "",
        verifier: second.pkce.verifier,
      });
      expect(lateExchange.status).toBe(400);
      expect((await lateExchange.json()).error).toBe("invalid_grant");
      expect((await userinfo(server, accessToken)).status).toBe(401);

      const third = await startAuthorization(server, first.jar, { clientId, scope: "openid" });
      expect(await loginReasons(third.location)).toContain("active_membership");
    });

    it.for([
      { case: "an open client, not a member", membersOnly: false, status: null, allowed: true },
      { case: "a members-only client, not a member", membersOnly: true, status: null, allowed: false },
      { case: "a members-only client, active member", membersOnly: true, status: "active", allowed: true },
      { case: "a members-only client, resigned member", membersOnly: true, status: "resigned", allowed: false },
      {
        case: "a members-only client, awaiting payment",
        membersOnly: true,
        status: "awaiting_payment",
        allowed: false,
      },
    ] as const)("canUseClient: $case → $allowed", async ({ membersOnly, status, allowed }) => {
      const { canUseClient } = await import("../../src/lib/server/oidc/access");
      const [userId, clientId] = await Promise.all([createUser(), newClient(membersOnly)]);
      if (status) await addMembership(userId, new Date(Date.now() - DAY), new Date(Date.now() + DAY), status);
      expect(await canUseClient(userId, clientId)).toBe(allowed);
    });
  });
});
