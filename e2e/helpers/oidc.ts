import {
  expect,
  type APIRequestContext,
  type Browser,
  type BrowserContext,
  type Page,
  type Route,
  type Request,
} from "@playwright/test";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type { relations } from "../../src/lib/server/db/relations";
import * as table from "../../src/lib/server/db/schema";
import crypto from "node:crypto";
import { encodeBase64url, encodeHexLowerCase } from "@oslojs/encoding";

export type TestDb = PostgresJsDatabase<typeof relations>;

export const REDIRECT_URI = "http://localhost:3000/callback";
export const ALLOW_BUTTON = /Salli pääsy|Allow access/i;

export function getBaseUrl(): string {
  const port = process.env.E2E_PORT || "4173";
  return `http://localhost:${port}`;
}

export function generatePkce() {
  const verifier = crypto.randomBytes(32).toString("base64url");
  const challenge = crypto.createHash("sha256").update(verifier).digest("base64url");
  return { verifier, challenge };
}

/** A Rekisteri session for the user; `createdAt` sets when they signed in (default now). */
export async function createSessionCookie(db: TestDb, userId: string, { createdAt }: { createdAt?: Date } = {}) {
  const bytes = crypto.getRandomValues(new Uint8Array(18));
  const token = encodeBase64url(bytes);
  const sessionId = encodeHexLowerCase(crypto.createHash("sha256").update(token).digest());
  const expiresAt = new Date(Date.now() + 1000 * 60 * 60 * 24 * 30);

  await db.insert(table.session).values({
    id: sessionId,
    userId,
    expiresAt,
    createdAt,
  });

  return {
    name: "auth-session",
    value: token,
    url: getBaseUrl(),
  };
}

export async function createTestContext(browser: Browser) {
  const context = await browser.newContext();
  await context.route(/http:\/\/localhost:3000/, (route: Route) =>
    route.fulfill({ status: 200, contentType: "text/html", body: "<html><body>Mock Callback</body></html>" }),
  );
  return context;
}

export async function waitForCallbackUrl(page: Page, action?: () => Promise<unknown>): Promise<URL> {
  if (action) {
    const runAction = async () => {
      try {
        await action();
      } catch {
        // Navigation may redirect to an unhosted test callback URL without failing the test
      }
    };
    const [req] = await Promise.all([
      page.waitForRequest((req: Request) => req.url().startsWith("http://localhost:3000/callback")),
      runAction(),
    ]);
    return new URL(req.url());
  }
  const req = await page.waitForRequest((req: Request) => req.url().startsWith("http://localhost:3000/callback"));
  return new URL(req.url());
}

export function authorizeUrl(
  clientId: string,
  { scope = "openid", challenge = generatePkce().challenge, ...extra }: Record<string, string> = {},
) {
  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: REDIRECT_URI,
    response_type: "code",
    scope,
    state: "s",
    code_challenge: challenge,
    code_challenge_method: "S256",
    ...extra,
  });
  return `${getBaseUrl()}/oidc/authorize?${params}`;
}

/** Opens the URL in a fresh tab; reports whether it went straight to the app. */
export async function openTab(context: BrowserContext, url: string) {
  const page = await context.newPage();
  let reachedCallback = false;
  page.on("request", (req) => {
    if (req.url().startsWith(REDIRECT_URI)) reachedCallback = true;
  });
  try {
    await page.goto(url);
  } catch {
    // A redirect to the unhosted callback errors out; reachedCallback tells the story
  }
  return { page, reachedCallback: () => reachedCallback };
}

export async function exchangeCode(
  request: APIRequestContext,
  { clientId, secret, code, verifier }: { clientId: string; secret: string; code: string; verifier: string },
) {
  return request.post(`${getBaseUrl()}/oidc/token`, {
    headers: { authorization: `Basic ${Buffer.from(`${clientId}:${secret}`).toString("base64")}` },
    form: { grant_type: "authorization_code", code, redirect_uri: REDIRECT_URI, code_verifier: verifier },
  });
}

export function decodeJwt(jwt: string) {
  const parts = jwt.split(".");
  expect(parts).toHaveLength(3);

  const headerPart = parts[0] || "";
  const payloadPart = parts[1] || "";
  const signature = parts[2] || "";

  const headerJson = Buffer.from(headerPart, "base64url").toString("utf8");
  const payloadJson = Buffer.from(payloadPart, "base64url").toString("utf8");

  return {
    header: JSON.parse(headerJson) as { alg?: string; kid?: string },
    payload: JSON.parse(payloadJson) as {
      iss?: string;
      aud?: string | string[];
      sub?: string;
      iat?: number;
      exp?: number;
      [key: string]: unknown;
    },
    signature,
  };
}

export function validateIdTokenSecurityAndClaims(
  idTokenStr: string,
  expectedClientId: string,
  expectedUserId: string,
  expectedIssuer = getBaseUrl(),
) {
  expect(typeof idTokenStr).toBe("string");
  const { header, payload, signature } = decodeJwt(idTokenStr);

  // 1. Header correctness & security
  expect(header.alg).toBe("RS256");
  expect(header.kid).toBeTruthy();

  // 2. Cryptographic signature present
  expect(signature).toBeTruthy();
  expect(signature.length).toBeGreaterThan(32);

  // 3. Issuer verification
  expect(payload.iss).toBe(expectedIssuer);

  // 4. Audience verification (client_id)
  if (Array.isArray(payload.aud)) {
    expect(payload.aud).toContain(expectedClientId);
  } else {
    expect(payload.aud).toBe(expectedClientId);
  }

  // 5. Subject verification (user ID)
  expect(payload.sub).toBe(expectedUserId);

  // 6. Timestamps security checks
  const nowInSec = Math.floor(Date.now() / 1000);
  expect(typeof payload.iat).toBe("number");
  expect(typeof payload.exp).toBe("number");

  // iat must be recent (within last 60 seconds)
  expect(payload.iat).toBeGreaterThan(nowInSec - 60);
  expect(payload.iat).toBeLessThanOrEqual(nowInSec + 10);

  // exp must be strictly after iat
  expect(payload.exp).toBeGreaterThan(payload.iat || 0);

  return payload;
}

export function validateTokenResponseFormat(tokenData: Record<string, unknown>) {
  expect(typeof tokenData.id_token).toBe("string");
  expect(typeof tokenData.access_token).toBe("string");
  expect(tokenData.token_type).toBe("Bearer");
}
