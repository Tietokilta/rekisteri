import { error, type RequestEvent } from "@sveltejs/kit";
import { timingSafeEqual } from "node:crypto";
import { and, eq, isNotNull } from "drizzle-orm";
import { db } from "#lib/server/db/index.js";
import * as table from "#lib/server/db/schema.js";
import type { EmailOTP } from "#lib/server/db/schema.js";
import {
  createEmailOTP,
  deleteEmailCookie,
  deleteEmailOTP,
  deleteEmailOTPCookie,
  getEmailOTPFromRequest,
  sendOTPBucket,
  sendOTPEmail,
  setEmailCookie,
  setEmailOTPCookie,
} from "#lib/server/auth/email.js";
import { ExpiringTokenBucket } from "#lib/server/auth/rate-limit.js";
import { createSession, generateSessionToken, setSessionTokenCookie } from "#lib/server/auth/session.js";
import {
  createSecondaryEmail,
  getUserByEmail,
  getUserSecondaryEmails,
  markSecondaryEmailVerified,
  verifiedSecondaryEmail,
} from "#lib/server/auth/secondary-email.js";
import { createAuditLog } from "#lib/server/audit.js";
import { setAccountSwitchNotice } from "#lib/server/auth/account-switch-notice.js";
import { getLL } from "#lib/server/i18n.js";
import { sendMemberEmail } from "#lib/server/emails/index.js";
import { getCustomizations } from "#lib/server/customization/cache.js";
import { describeDevice } from "#lib/server/user-agent.js";
import { preferredLanguageToLocale, type Locale } from "#lib/i18n/routing.js";

// 5 wrong codes per address per 30 minutes, shared by verifying and switching accounts
const otpVerifyBucket = new ExpiringTokenBucket<string>(5, 60 * 30);

/**
 * Add an unverified secondary email for the user and send a code to it.
 *
 * Responds the same way whether or not another account uses the address,
 * so it can't be used to find out which emails are registered.
 */
export async function startSecondaryEmailVerification(event: RequestEvent, userId: string, email: string) {
  await createSecondaryEmail(userId, email);

  const otp = await createEmailOTP(email);
  sendOTPEmail(otp.email, otp.code, event.locals.locale);
  setEmailCookie(event, otp.email, otp.expiresAt);
  setEmailOTPCookie(event, otp);
}

type CodeCheck =
  | { status: "ok"; otp: EmailOTP }
  | { status: "invalid" }
  | { status: "expired_resent" }
  | { status: "expired_missing" }
  | { status: "rate_limited" };

/** Check a code against the OTP in this browser's cookies. */
async function checkCode(event: RequestEvent, code: string): Promise<CodeCheck> {
  otpVerifyBucket.cleanup();

  // The code's cookie expires with the code, so after a long wait there is nothing to resend
  const otp = await getEmailOTPFromRequest(event);
  if (otp === null) {
    return { status: "expired_missing" };
  }

  if (!otpVerifyBucket.check(otp.email, 1)) {
    return { status: "rate_limited" };
  }

  if (Date.now() >= otp.expiresAt.getTime()) {
    otpVerifyBucket.consume(otp.email, 1);
    sendOTPBucket.cleanup();
    if (!sendOTPBucket.consume(otp.email, 1)) {
      return { status: "rate_limited" };
    }
    const fresh = await createEmailOTP(otp.email);
    sendOTPEmail(fresh.email, fresh.code, event.locals.locale);
    setEmailCookie(event, fresh.email, fresh.expiresAt);
    setEmailOTPCookie(event, fresh);
    return { status: "expired_resent" };
  }

  // Constant-time comparison, padded to the expected length
  const expected = Buffer.from(otp.code, "utf8");
  const provided = Buffer.from(code.toLocaleUpperCase("en").padEnd(otp.code.length, "\0"), "utf8");
  if (expected.length !== provided.length || !timingSafeEqual(expected, provided)) {
    // Only wrong codes use attempts, so an accepted code can still be used to switch accounts
    otpVerifyBucket.consume(otp.email, 1);
    return { status: "invalid" };
  }

  return { status: "ok", otp };
}

async function clearCode(event: RequestEvent, otp: EmailOTP) {
  deleteEmailCookie(event);
  await deleteEmailOTP(otp.id);
  deleteEmailOTPCookie(event);
}

export type ConfirmResult =
  | { status: "verified"; email: string; expiresAt: Date | null }
  // merge: switching deletes the current (empty) account and moves its address to the other one
  | { status: "conflict"; email: string; merge: boolean }
  | Exclude<CodeCheck, { status: "ok" }>;

/**
 * Verify the code for a secondary email the user is adding.
 *
 * If the address turns out to belong to another account, it is not added and
 * "conflict" is returned. The code stays valid so the user can use it to sign
 * in to that account with switchToEmailOwner.
 */
export async function confirmSecondaryEmail(event: RequestEvent, userId: string, code: string): Promise<ConfirmResult> {
  const LL = getLL(event.locals.locale);

  const check = await checkCode(event, code);
  if (check.status !== "ok") {
    return check;
  }
  const { otp } = check;

  const secondaryEmails = await getUserSecondaryEmails(userId);
  const emailToVerify = secondaryEmails.find((e) => e.email === otp.email);
  if (!emailToVerify) {
    // Already removed by an earlier conflict, e.g. when the code expired on the conflict screen
    const owner = await getUserByEmail(otp.email);
    if (owner && owner.id !== userId) {
      return { status: "conflict", email: otp.email, merge: await isEmptyAccount(userId) };
    }
    error(404, LL.auth.emailNotFound());
  }

  const result = await markSecondaryEmailVerified(emailToVerify.id, userId);
  if (result.status === "not_found") {
    error(404, LL.auth.emailNotFound());
  }
  if (result.status === "conflict") {
    // The claim can never be verified by this user, so don't leave it behind
    await db.delete(table.secondaryEmail).where(eq(table.secondaryEmail.id, emailToVerify.id));
    return { status: "conflict", email: otp.email, merge: await isEmptyAccount(userId) };
  }

  await clearCode(event, otp);
  return { status: "verified", email: otp.email, expiresAt: result.email.expiresAt };
}

/**
 * An account is "empty" if deleting it loses nothing the user would miss:
 * no memberships, passkeys, verified secondary emails, meeting attendance, apps signed in to or admin role.
 * Typically created moments ago by signing in with a new address.
 */
async function isEmptyAccount(userId: string): Promise<boolean> {
  const [user] = await db.select({ adminRole: table.user.adminRole }).from(table.user).where(eq(table.user.id, userId));
  if (!user || user.adminRole !== "none") return false;

  const [member, passkey, verifiedEmail, attendance, oidcConsent, oidcEntity] = await Promise.all([
    db.select({ id: table.member.id }).from(table.member).where(eq(table.member.userId, userId)).limit(1),
    db.select({ id: table.passkey.id }).from(table.passkey).where(eq(table.passkey.userId, userId)).limit(1),
    db
      .select({ id: table.secondaryEmail.id })
      .from(table.secondaryEmail)
      .where(and(eq(table.secondaryEmail.userId, userId), isNotNull(table.secondaryEmail.verifiedAt)))
      .limit(1),
    db
      .select({ id: table.meetingAttendee.id })
      .from(table.meetingAttendee)
      .where(eq(table.meetingAttendee.userId, userId))
      .limit(1),
    // Apps identify the user by id, so deleting the account would orphan their identity there
    db
      .select({ id: table.oidcConsent.id })
      .from(table.oidcConsent)
      .where(eq(table.oidcConsent.userId, userId))
      .limit(1),
    db.select({ id: table.oidcEntity.id }).from(table.oidcEntity).where(eq(table.oidcEntity.userId, userId)).limit(1),
  ]);

  return [member, passkey, verifiedEmail, attendance, oidcConsent, oidcEntity].every((rows) => rows.length === 0);
}

export type SwitchResult =
  | { status: "switched" }
  // The account changed since the prompt was shown, so it no longer says what would happen
  | { status: "changed"; merge: boolean }
  | Exclude<CodeCheck, { status: "ok" }>;

/**
 * Sign in to the account that owns the address the user just proved they control.
 *
 * The code from confirmSecondaryEmail is checked again here, so this is as strong
 * as signing in with that address. If the account being left is empty, it is
 * deleted: its audit history and the address it signed in with move to the other
 * account, so both addresses lead to the same account.
 *
 * `expectMerge` is what the prompt told the user. If that's no longer what would
 * happen, nothing changes and the code stays valid, so the user can confirm again.
 */
export async function switchToEmailOwner(
  event: RequestEvent,
  code: string,
  expectMerge: boolean,
): Promise<SwitchResult> {
  const LL = getLL(event.locals.locale);
  const currentUser = event.locals.user;
  const currentSession = event.locals.session;
  if (!currentUser || !currentSession) {
    error(401, LL.error.notAuthenticated());
  }

  const check = await checkCode(event, code);
  if (check.status !== "ok") {
    return check;
  }
  const { otp } = check;

  const owner = await getUserByEmail(otp.email);
  if (!owner || owner.id === currentUser.id) {
    error(400, LL.error.genericError());
  }

  const deleteCurrent = await isEmptyAccount(currentUser.id);
  if (deleteCurrent !== expectMerge) {
    return { status: "changed", merge: deleteCurrent };
  }

  const token = generateSessionToken();
  const session = await db.transaction(async (tx) => {
    // Consume the code with the switch: a failed switch leaves it usable, and a request that lost a race for it changes nothing
    const deleted = await tx
      .delete(table.emailOTP)
      .where(eq(table.emailOTP.id, otp.id))
      .returning({ id: table.emailOTP.id });
    if (deleted.length === 0) return null;

    // Lock the owner before their emails, in the same order as changing the primary email, to avoid a deadlock
    await tx.select({ id: table.user.id }).from(table.user).where(eq(table.user.id, owner.id)).for("update");

    // The code proves control of the address again, so renew it if it's the owner's expired secondary email
    const renewed = verifiedSecondaryEmail(owner.id, otp.email);
    await tx
      .update(table.secondaryEmail)
      .set({ verifiedAt: renewed.verifiedAt, expiresAt: renewed.expiresAt, updatedAt: renewed.updatedAt })
      .where(
        and(
          eq(table.secondaryEmail.userId, owner.id),
          eq(table.secondaryEmail.email, renewed.email),
          isNotNull(table.secondaryEmail.verifiedAt),
        ),
      );

    if (!deleteCurrent) {
      await tx.delete(table.session).where(eq(table.session.id, currentSession.id));
      return createSession(token, owner.id, tx);
    }
    await tx.delete(table.session).where(eq(table.session.userId, currentUser.id));
    await tx.update(table.auditLog).set({ userId: owner.id }).where(eq(table.auditLog.userId, currentUser.id));
    // Keep the profile and settings the user just filled in where the other account has none
    await tx
      .update(table.user)
      .set({
        firstNames: owner.firstNames ?? currentUser.firstNames,
        lastName: owner.lastName ?? currentUser.lastName,
        preferredName: owner.preferredName ?? currentUser.preferredName,
        homeMunicipality: owner.homeMunicipality ?? currentUser.homeMunicipality,
        preferredLanguage:
          owner.preferredLanguage === "unspecified" ? currentUser.preferredLanguage : owner.preferredLanguage,
        isAllowedEmails: owner.isAllowedEmails || currentUser.isAllowedEmails,
      })
      .where(eq(table.user.id, owner.id));
    // Unverified secondary emails are removed by cascade
    await tx.delete(table.user).where(eq(table.user.id, currentUser.id));
    // The user proved this address when they signed in, so it counts as verified from then
    const movedEmail = verifiedSecondaryEmail(owner.id, currentUser.email, currentSession.createdAt);
    await tx
      .insert(table.secondaryEmail)
      .values(movedEmail)
      .onConflictDoUpdate({
        target: [table.secondaryEmail.userId, table.secondaryEmail.email],
        set: { verifiedAt: movedEmail.verifiedAt, expiresAt: movedEmail.expiresAt, updatedAt: movedEmail.updatedAt },
      });
    return createSession(token, owner.id, tx);
  });
  if (!session) {
    return { status: "invalid" };
  }
  deleteEmailCookie(event);
  deleteEmailOTPCookie(event);
  setSessionTokenCookie(event, token, session.expiresAt);
  setAccountSwitchNotice(event, {
    userId: owner.id,
    accountEmail: otp.email,
    previousEmail: currentUser.email,
    moved: deleteCurrent,
  });

  await createAuditLog({
    userId: owner.id,
    action: "auth.account_switch",
    targetType: "user",
    targetId: owner.id,
    metadata: {
      fromUserId: currentUser.id,
      fromEmail: currentUser.email,
      verifiedEmail: otp.email,
      deletedFromAccount: deleteCurrent,
    },
    ipAddress: event.getClientAddress(),
    userAgent: event.request.headers.get("user-agent") || undefined,
  });

  if (deleteCurrent) {
    const ownerLocale = preferredLanguageToLocale(owner.preferredLanguage) ?? event.locals.locale;
    void sendAccountMergedEmails({
      movedEmail: currentUser.email,
      movedLocale: event.locals.locale,
      accountEmail: owner.email,
      accountLocale: ownerLocale,
      device: describeDevice(event.request.headers.get("user-agent")),
    }).catch((err: unknown) => {
      console.error("[Email] Failed to send account merged emails for", owner.id, ":", err);
    });
  }

  return { status: "switched" };
}

/**
 * Tell both addresses that the moved one now signs in to the other account,
 * so a merge nobody meant to make doesn't go unnoticed.
 */
async function sendAccountMergedEmails({
  movedEmail,
  movedLocale,
  accountEmail,
  accountLocale,
  device,
}: {
  movedEmail: string;
  movedLocale: Locale;
  accountEmail: string;
  accountLocale: Locale;
  device: string | null;
}) {
  const { overseerContact } = await getCustomizations();
  const metadata = { movedEmail, accountEmail, contactEmail: overseerContact, mergedAt: new Date(), device };
  await Promise.all([
    sendMemberEmail({
      recipientEmail: accountEmail,
      emailType: "account_merged_owner",
      metadata,
      locale: accountLocale,
    }),
    sendMemberEmail({ recipientEmail: movedEmail, emailType: "account_merged_moved", metadata, locale: movedLocale }),
  ]);
}
