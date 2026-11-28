import { generateRandomOTP } from "./utils";
import { db } from "#lib/server/db/index.js";
import { ExpiringTokenBucket } from "./rate-limit";
import { encodeBase32LowerCaseNoPadding } from "@oslojs/encoding";
import * as table from "#lib/server/db/schema.js";
import { and, eq, lt } from "drizzle-orm";
import { dev } from "$app/env";
import { env } from "#lib/server/env.js";
import { sendMemberEmail } from "#lib/server/emails/index.js";

import type { EmailOTP } from "#lib/server/db/schema.js";
import type { RequestEvent } from "@sveltejs/kit";

export const emailCookieName = "email";
export const emailOTPCookieName = "email_otp";

export function setEmailCookie(event: RequestEvent, email: string, expiresAt: Date): void {
  event.cookies.set(emailCookieName, email, {
    expires: expiresAt,
    path: "/",
    httpOnly: true,
    secure: !dev && !env.TEST,
    sameSite: "lax",
  });
}

export function deleteEmailCookie(event: RequestEvent): void {
  event.cookies.delete(emailCookieName, {
    path: "/",
  });
}

async function getEmailOTP(id: string): Promise<EmailOTP | null> {
  const [result] = await db.select().from(table.emailOTP).where(eq(table.emailOTP.id, id));
  return result ?? null;
}

export async function createEmailOTP(email: string): Promise<EmailOTP> {
  // Normalize email to lowercase for consistent storage and lookup
  const normalizedEmail = email.toLowerCase();

  // Delete only expired OTPs for this email to prevent accumulation.
  // Pending codes must survive: each code is looked up by the id stored in
  // its browser's cookie, so deleting all of them here would cancel a
  // sign-in (or email verification) another browser is about to complete.
  await db
    .delete(table.emailOTP)
    .where(and(eq(table.emailOTP.email, normalizedEmail), lt(table.emailOTP.expiresAt, new Date())));

  const idBytes = new Uint8Array(20);
  crypto.getRandomValues(idBytes);
  const id = encodeBase32LowerCaseNoPadding(idBytes);

  const code = generateRandomOTP();
  const expiresAt = new Date(Date.now() + 1000 * 60 * 10);

  const otp: EmailOTP = {
    id,
    code,
    email: normalizedEmail,
    expiresAt,
  };

  await db.insert(table.emailOTP).values(otp);
  return otp;
}

export async function deleteEmailOTP(id: string): Promise<void> {
  await db.delete(table.emailOTP).where(eq(table.emailOTP.id, id));
}

export function sendOTPEmail(email: string, code: string, locale: "fi" | "en" = "fi"): void {
  void sendMemberEmail({
    recipientEmail: email,
    emailType: "otp",
    metadata: { code },
    locale,
    headers: {
      // Apple domain-bound codes
      "X-Apple-DBC": "1",
      // Help email clients identify OTP
      "X-Entity-Ref-ID": crypto.randomUUID(),
    },
  }).catch((err) => {
    // Critical: OTP emails are essential for authentication
    // Log with high severity and consider alerting in production monitoring
    console.error("[Email] CRITICAL: Failed to send OTP email to", email, ":", err);
  });
}

export function setEmailOTPCookie(event: RequestEvent, otp: EmailOTP): void {
  event.cookies.set(emailOTPCookieName, otp.id, {
    httpOnly: true,
    path: "/",
    secure: !dev && !env.TEST,
    sameSite: "lax",
    expires: otp.expiresAt,
  });
}

export function deleteEmailOTPCookie(event: RequestEvent): void {
  event.cookies.delete(emailOTPCookieName, {
    httpOnly: true,
    path: "/",
    secure: !dev && !env.TEST,
    sameSite: "lax",
    maxAge: 0,
  });
}

export async function getEmailOTPFromRequest(event: RequestEvent): Promise<EmailOTP | null> {
  const id = event.cookies.get("email_otp") ?? null;
  if (id === null) {
    return null;
  }
  const otp = await getEmailOTP(id);
  if (otp === null) {
    deleteEmailOTPCookie(event);
  }
  return otp;
}

export const sendOTPBucket = new ExpiringTokenBucket<string>(3, 60 * 10);
