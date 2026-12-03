import crypto from "node:crypto";
import { createServer, type RequestListener, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { createTestDatabase, stopTestDatabase, type TestDatabase } from "./db";
import * as table from "../../src/lib/server/db/schema";

export const REDIRECT_URI = "https://app.example.com/callback";

export function generatePkce() {
  const verifier = crypto.randomBytes(32).toString("base64url");
  const challenge = crypto.createHash("sha256").update(verifier).digest("base64url");
  return { verifier, challenge };
}

/**
 * Runs oidc-provider on a real HTTP server, the same way src/oidc-mount.ts serves it in
 * production, against a fresh test database.
 */
export async function startOidcTestServer() {
  const testDb = await createTestDatabase();

  // The issuer comes from PUBLIC_URL, so pick the port before the provider module loads
  const app: { handler?: RequestListener } = {};
  const server: Server = createServer((req, res) => app.handler?.(req, res));
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  // Under vitest, $app/env/private is a snapshot taken when Vite starts, so process.env changes don't
  // reach it. Override the parsed env instead, before the DB and provider modules read it.
  const { env } = await import("../../src/lib/server/env");
  Object.assign(env, { DATABASE_URL: testDb.connectionUri, PUBLIC_URL: baseUrl, OIDC_ENABLED: true });

  const { getOidcProvider } = await import("../../src/lib/server/oidc/provider");
  const { finishInteraction } = await import("../../src/lib/server/oidc/interaction");
  const provider = getOidcProvider();
  // Koa reports request errors itself, so the promise each request returns resolves
  const handle = provider.callback();
  app.handler = (req, res) => void handle(req, res);

  return {
    baseUrl,
    db: testDb.db,
    provider,
    finishInteraction,
    async stop() {
      await new Promise((resolve) => server.close(resolve));
      await stopTestDatabase(testDb);
    },
  };
}

export type OidcTestServer = Awaited<ReturnType<typeof startOidcTestServer>>;

export async function createClient(
  db: TestDatabase["db"],
  values: { clientId: string; secret: string; scopes: string[]; requireActiveMembership?: boolean },
) {
  const { hashClientSecret } = await import("../../src/lib/server/oidc/secret");
  await db.insert(table.oidcClient).values({
    clientId: values.clientId,
    name: values.clientId,
    clientSecret: hashClientSecret(values.secret),
    redirectUris: [REDIRECT_URI],
    scopes: values.scopes,
    requireActiveMembership: values.requireActiveMembership ?? false,
  });
}

/** Minimal cookie jar: enough for the provider's own cookies and the Rekisteri session cookie. */
export class CookieJar {
  private cookies = new Map<string, string>();

  set(name: string, value: string) {
    this.cookies.set(name, value);
  }

  has(name: string) {
    return this.cookies.has(name);
  }

  delete(name: string) {
    this.cookies.delete(name);
  }

  store(res: Response) {
    for (const header of res.headers.getSetCookie()) {
      const [pair = ""] = header.split(";", 1);
      const eq = pair.indexOf("=");
      const value = pair.slice(eq + 1);
      if (value) this.cookies.set(pair.slice(0, eq), value);
      else this.cookies.delete(pair.slice(0, eq));
    }
  }

  header() {
    return [...this.cookies].map(([name, value]) => `${name}=${value}`).join("; ");
  }
}

/** Signs `userId` in to Rekisteri (a new session) in `jar`, replacing the jar's earlier session cookie. */
export async function signIn(db: TestDatabase["db"], userId: string, jar = new CookieJar()) {
  const token = crypto.randomBytes(18).toString("base64url");
  const sessionId = crypto.createHash("sha256").update(token).digest("hex");
  await db.insert(table.session).values({ id: sessionId, userId, expiresAt: new Date(Date.now() + 86_400_000) });
  jar.set("auth-session", token);
  return { jar, sessionId };
}

async function get(url: string, jar: CookieJar) {
  const res = await fetch(url, { redirect: "manual", headers: { cookie: jar.header() } });
  jar.store(res);
  return res;
}

type AuthorizationRequest = {
  clientId: string;
  scope: string;
  pkce?: ReturnType<typeof generatePkce>;
  /** Extra authorization request parameters, e.g. `prompt` or `id_token_hint` */
  params?: Record<string, string>;
};

/**
 * Sends the browser holding `jar` to the authorization endpoint and returns where the provider sends
 * it: the login page (`/oidc/login/{uid}`) when it needs an interaction, otherwise the callback.
 */
export async function startAuthorization(
  server: OidcTestServer,
  jar: CookieJar,
  { clientId, scope, pkce = generatePkce(), params = {} }: AuthorizationRequest,
) {
  const query = new URLSearchParams({
    client_id: clientId,
    redirect_uri: REDIRECT_URI,
    response_type: "code",
    scope,
    state: "state",
    code_challenge: pkce.challenge,
    code_challenge_method: "S256",
    ...params,
  });
  const start = await get(`${server.baseUrl}/oidc/authorize?${query}`, jar);
  return { location: new URL(start.headers.get("location") ?? "", server.baseUrl), pkce };
}

/** The interaction behind a login page URL, or null when `location` isn't the login page. */
export async function interactionAt(server: OidcTestServer, location: URL) {
  if (!location.pathname.startsWith("/oidc/login/")) return null;
  return server.provider.Interaction.find(location.pathname.split("/").pop() ?? "");
}

/**
 * Runs the authorization code flow as a signed-in user who approves the consent screen, the way
 * the login page does it, and returns the URL the provider finally redirects the browser to.
 * Signs `userId` in to Rekisteri in `jar` first; pass the jar of an earlier call to keep its
 * provider session.
 */
export async function authorize(
  server: OidcTestServer,
  { userId, jar = new CookieJar(), ...request }: AuthorizationRequest & { userId: string; jar?: CookieJar },
) {
  await signIn(server.db, userId, jar);
  const { location, pkce } = await startAuthorization(server, jar, request);
  // Errors before any interaction (unknown client, bad redirect_uri…) and flows the provider
  // completes without one end here
  if (!location.pathname.startsWith("/oidc/login/")) return { location, pkce, jar };
  const interaction = await interactionAt(server, location);
  if (!interaction) throw new Error(`Interaction for ${location.pathname} not found`);

  const grant = new server.provider.Grant({ accountId: userId, clientId: request.clientId });
  grant.addOIDCScope(request.scope);
  const grantId = await grant.save();

  let returnTo = "";
  try {
    await server.finishInteraction(interaction, { login: { accountId: userId }, consent: { grantId } });
  } catch (error) {
    returnTo = (error as { location?: string }).location ?? "";
  }
  let res = await get(returnTo, jar);
  // Signing in a different account than the provider session's first logs that session out, through
  // a page that auto-submits a form to the logout endpoint, which then resumes the authorization
  for (let hops = 0; hops < 5; hops++) {
    const form = res.status === 200 ? autoSubmitForm(await res.text()) : null;
    const next = res.headers.get("location");
    if (form) {
      res = await post(form.action, form.fields, jar);
    } else if (next && new URL(next, server.baseUrl).href.startsWith(`${server.baseUrl}/oidc/authorize`)) {
      res = await get(new URL(next, server.baseUrl).href, jar);
    } else {
      break;
    }
  }
  return { location: new URL(res.headers.get("location") ?? "", server.baseUrl), pkce, jar };
}

async function post(url: string, fields: Record<string, string>, jar: CookieJar) {
  const res = await fetch(url, {
    method: "POST",
    redirect: "manual",
    headers: { cookie: jar.header(), "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(fields),
  });
  jar.store(res);
  return res;
}

/** The provider's self-submitting form pages (logout confirmation): where they post, and what. */
function autoSubmitForm(html: string) {
  const action = /<form method="post" action="([^"]+)"/.exec(html)?.[1];
  if (!action) return null;
  const fields = Object.fromEntries(
    [...html.matchAll(/<input type="hidden" name="([^"]+)" value="([^"]*)"\/>/g)].map(([, name, value]) => [
      name,
      value,
    ]),
  );
  return { action, fields };
}

export async function exchangeCode(
  server: OidcTestServer,
  { clientId, secret, code, verifier }: { clientId: string; secret: string; code: string; verifier: string },
) {
  return tokenRequest(server, clientId, secret, {
    grant_type: "authorization_code",
    code,
    redirect_uri: REDIRECT_URI,
    code_verifier: verifier,
  });
}

export async function refresh(
  server: OidcTestServer,
  { clientId, secret, refreshToken }: { clientId: string; secret: string; refreshToken: string },
) {
  return tokenRequest(server, clientId, secret, { grant_type: "refresh_token", refresh_token: refreshToken });
}

function tokenRequest(server: OidcTestServer, clientId: string, secret: string, body: Record<string, string>) {
  return fetch(`${server.baseUrl}/oidc/token`, {
    method: "POST",
    headers: {
      authorization: `Basic ${Buffer.from(`${clientId}:${secret}`).toString("base64")}`,
      "content-type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams(body),
  });
}

export type TokenResponse = { access_token: string; id_token: string; scope: string; refresh_token?: string };

/** Signs in, exchanges the code and returns the token response. */
export async function getTokens(server: OidcTestServer, options: Parameters<typeof authorize>[1] & { secret: string }) {
  const { location, pkce } = await authorize(server, options);
  const code = location.searchParams.get("code");
  if (!code) throw new Error(`No code in ${location.href}`);
  const res = await exchangeCode(server, { ...options, code, verifier: pkce.verifier });
  if (res.status !== 200) throw new Error(`Token exchange failed: ${res.status} ${await res.text()}`);
  return (await res.json()) as TokenResponse;
}

export async function userinfo(server: OidcTestServer, accessToken: string) {
  const res = await fetch(`${server.baseUrl}/oidc/userinfo`, { headers: { authorization: `Bearer ${accessToken}` } });
  return { status: res.status, claims: (res.status === 200 ? await res.json() : {}) as Record<string, unknown> };
}

export function decodeJwtPayload(jwt: string): Record<string, unknown> {
  return JSON.parse(Buffer.from(jwt.split(".", 2)[1] ?? "", "base64url").toString("utf8"));
}
