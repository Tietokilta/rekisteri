import type { RequestEvent } from "@sveltejs/kit";
import { and, count, eq, gt, ne } from "drizzle-orm";
import { encodeBase64url } from "@oslojs/encoding";
import { dev } from "$app/env";
import { env } from "#lib/server/env.js";
import { db } from "#lib/server/db/index.js";
import * as table from "#lib/server/db/schema.js";
import { hashSessionToken } from "./utils";
const DAY_IN_MS = 1000 * 60 * 60 * 24;

export const sessionCookieName = "auth-session";

export function generateSessionToken() {
  const bytes = crypto.getRandomValues(new Uint8Array(18));
  const token = encodeBase64url(bytes);
  return token;
}

export async function createSession(token: string, userId: string, executor: Pick<typeof db, "insert"> = db) {
  const sessionId = hashSessionToken(token);
  const session: table.Session = {
    id: sessionId,
    userId,
    expiresAt: new Date(Date.now() + DAY_IN_MS * 30),
    createdAt: new Date(),
  };
  await executor.insert(table.session).values(session);
  return session;
}

export async function validateSessionToken(token: string) {
  const sessionId = hashSessionToken(token);
  const [result] = await db
    .select({
      // Adjust user table here to tweak returned data
      user: {
        id: table.user.id,
        email: table.user.email,
        firstNames: table.user.firstNames,
        lastName: table.user.lastName,
        preferredName: table.user.preferredName,
        homeMunicipality: table.user.homeMunicipality,
        preferredLanguage: table.user.preferredLanguage,
        isAllowedEmails: table.user.isAllowedEmails,
        adminRole: table.user.adminRole,
      },
      session: table.session,
    })
    .from(table.session)
    .innerJoin(table.user, eq(table.session.userId, table.user.id))
    .where(eq(table.session.id, sessionId));

  if (!result) {
    return { session: null, user: null };
  }
  const { session, user } = result;

  const sessionExpired = Date.now() >= session.expiresAt.getTime();
  if (sessionExpired) {
    await db.delete(table.session).where(eq(table.session.id, session.id));
    return { session: null, user: null };
  }

  const renewSession = Date.now() >= session.expiresAt.getTime() - DAY_IN_MS * 15;
  if (renewSession) {
    session.expiresAt = new Date(Date.now() + DAY_IN_MS * 30);
    await db.update(table.session).set({ expiresAt: session.expiresAt }).where(eq(table.session.id, session.id));
  }

  return { session, user };
}

export type SessionValidationResult = Awaited<ReturnType<typeof validateSessionToken>>;

export async function invalidateSession(sessionId: string) {
  await db.delete(table.session).where(eq(table.session.id, sessionId));
}

/**
 * Ends every session of the user except `keepSessionId`, e.g. the one making the request.
 * Returns how many of them could still sign in; expired ones awaiting cleanup go too but don't count.
 */
export async function invalidateOtherSessions(
  userId: string,
  keepSessionId: string,
  executor: Pick<typeof db, "delete"> = db,
): Promise<number> {
  const deleted = await executor
    .delete(table.session)
    .where(and(eq(table.session.userId, userId), ne(table.session.id, keepSessionId)))
    .returning({ expiresAt: table.session.expiresAt });
  const now = Date.now();
  return deleted.filter((row) => row.expiresAt.getTime() > now).length;
}

/** How many unexpired sessions the user has besides `keepSessionId`. */
export async function countOtherSessions(userId: string, keepSessionId: string): Promise<number> {
  const [row] = await db
    .select({ count: count() })
    .from(table.session)
    .where(
      and(
        eq(table.session.userId, userId),
        ne(table.session.id, keepSessionId),
        gt(table.session.expiresAt, new Date()),
      ),
    );
  return row?.count ?? 0;
}

export function setSessionTokenCookie(event: RequestEvent, token: string, expiresAt: Date) {
  event.cookies.set(sessionCookieName, token, {
    expires: expiresAt,
    path: "/",
    httpOnly: true,
    secure: !dev && !env.TEST,
    sameSite: "lax",
  });
}

export function deleteSessionTokenCookie(event: RequestEvent) {
  event.cookies.delete(sessionCookieName, {
    path: "/",
  });
}
