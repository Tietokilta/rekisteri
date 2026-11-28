import { error, redirect, isRedirect, isHttpError, invalid } from "@sveltejs/kit";
import { getRequestEvent, query, form } from "$app/server";
import * as v from "valibot";
import { dev } from "$app/env";
import {
  getUserSecondaryEmails,
  deleteSecondaryEmail,
  getSecondaryEmailById,
  changePrimaryEmail,
} from "#lib/server/auth/secondary-email.js";
import {
  createEmailOTP,
  sendOTPEmail,
  sendOTPBucket,
  emailCookieName,
  emailOTPCookieName,
} from "#lib/server/auth/email.js";
import { route } from "#lib/ROUTES.js";
import { ExpiringTokenBucket } from "#lib/server/auth/rate-limit.js";
import { addSecondaryEmailSchema } from "./secondary-emails.schema";
import { env } from "#lib/server/env.js";
import { startSecondaryEmailVerification } from "#lib/server/auth/email-verification.js";
import { getLL } from "#lib/server/i18n.js";
import { dismissPersonalEmailPromptFor } from "#lib/server/auth/personal-email-prompt.js";
import { invalidateOtherSessions } from "#lib/server/auth/session.js";
import { auditFromEvent } from "#lib/server/audit.js";

// Rate limit: 10 add attempts per user per hour in production, 1000 in test mode
// SECURITY: Prevents email enumeration attacks
// Higher limit when UNSAFE_DISABLE_RATE_LIMITS is set (for e2e tests)
const isRateLimitDisabled = dev || env.UNSAFE_DISABLE_RATE_LIMITS;
const addEmailBucket = new ExpiringTokenBucket<string>(isRateLimitDisabled ? 1000 : 10, 60 * 60);

/**
 * List all secondary emails for the authenticated user
 */
export const listSecondaryEmails = query(async () => {
  const { locals } = getRequestEvent();

  if (!locals.user) {
    const LL = getLL(locals.locale);
    throw error(401, LL.error.notAuthenticated());
  }

  const emails = await getUserSecondaryEmails(locals.user.id);

  return { emails };
});

/**
 * Delete a secondary email via form submission
 */
export const deleteSecondaryEmailForm = form(
  v.object({
    emailId: v.pipe(v.string(), v.minLength(1)),
  }),
  async ({ emailId }) => {
    const event = getRequestEvent();
    const { locals } = event;

    const LL = getLL(locals.locale);

    if (!locals.user || !locals.session) {
      throw error(401, LL.error.notAuthenticated());
    }

    const email = await getSecondaryEmailById(emailId, locals.user.id);
    const success = await deleteSecondaryEmail(emailId, locals.user.id);

    if (!success) {
      throw error(404, LL.secondaryEmail.emailNotFound());
    }

    // Sessions don't record which address started them, so if someone else signed in with this one,
    // only ending every other session is sure to sign them out
    if (email?.verifiedAt) {
      const sessions = await invalidateOtherSessions(locals.user.id, locals.session.id);
      await auditFromEvent(event, "auth.sign_out_other_devices", {
        targetType: "user",
        targetId: locals.user.id,
        metadata: { reason: "email_removed", email: email.email, sessions },
      });
    }

    // Refresh the email list
    await listSecondaryEmails().refresh();

    return { success: true };
  },
);

/**
 * Re-verify an expired or unverified email
 */
export const reverifySecondaryEmailForm = form(
  v.object({
    emailId: v.pipe(v.string(), v.minLength(1)),
    next: v.optional(v.string()),
  }),
  async ({ emailId, next }) => {
    const { locals, cookies } = getRequestEvent();

    // Lazy cleanup to prevent memory leaks
    sendOTPBucket.cleanup();

    const LL = getLL(locals.locale);

    if (!locals.user) {
      throw error(401, LL.error.notAuthenticated());
    }

    const email = await getSecondaryEmailById(emailId, locals.user.id);
    if (!email) {
      throw error(404, LL.secondaryEmail.emailNotFound());
    }

    // Rate limit OTP sends per email address
    if (!sendOTPBucket.consume(email.email, 1)) {
      throw error(429, LL.error.tooManyRequests());
    }

    // Create OTP and send email
    const otp = await createEmailOTP(email.email);
    sendOTPEmail(email.email, otp.code, locals.locale);

    // Set cookies for verification flow (matching email.ts pattern)
    cookies.set(emailCookieName, email.email, {
      expires: otp.expiresAt,
      path: "/",
      httpOnly: true,
      secure: !dev && !env.TEST,
      sameSite: "lax",
    });

    // Set OTP cookie (otp.id is already encoded, don't double-encode it)
    cookies.set(emailOTPCookieName, otp.id, {
      expires: otp.expiresAt,
      path: "/",
      httpOnly: true,
      secure: !dev && !env.TEST,
      sameSite: "lax",
    });

    // Server-side redirect ensures cookies are properly set before navigation
    const verifyUrl = route("/[locale=locale]/settings/emails/verify", { locale: locals.locale });
    redirect(303, next ? `${verifyUrl}?next=${encodeURIComponent(next)}` : verifyUrl);
  },
);

/**
 * Change primary email via form submission
 */
export const changePrimaryEmailForm = form(
  v.object({
    emailId: v.pipe(v.string(), v.minLength(1, "Email ID is required")),
  }),
  async ({ emailId }) => {
    const event = getRequestEvent();

    const LL = getLL(event.locals.locale);

    if (!event.locals.user) {
      throw error(401, LL.error.notAuthenticated());
    }

    const success = await changePrimaryEmail(emailId, event.locals.user.id, event);

    if (!success) {
      throw error(400, LL.secondaryEmail.couldNotChangePrimary());
    }
  },
);

/**
 * Add a new secondary email via form submission
 */
export const addSecondaryEmailForm = form(addSecondaryEmailSchema, async ({ email, next }, issue) => {
  const event = getRequestEvent();
  const { locals } = event;

  // Lazy cleanup to prevent memory leaks
  addEmailBucket.cleanup();

  const LL = getLL(locals.locale);

  if (!locals.user) {
    throw error(401, LL.error.notAuthenticated());
  }

  // Rate limit by user ID to prevent enumeration
  if (!addEmailBucket.consume(locals.user.id, 1)) {
    throw error(429, LL.secondaryEmail.tooManyAttempts());
  }

  // The address may belong to another account, so also apply the per-recipient limit used by sign-in
  sendOTPBucket.cleanup();
  if (!sendOTPBucket.consume(email, 1)) {
    throw error(429, LL.secondaryEmail.tooManyAttempts());
  }

  // Translation map for errors thrown by createSecondaryEmail / extractDomain
  const errorTranslations: Record<string, string> = {
    "Invalid email format": LL.secondaryEmail.invalidEmail(),
    "Invalid email format: missing domain": LL.secondaryEmail.invalidEmail(),
    "This is already your primary email": LL.secondaryEmail.alreadyPrimary(),
    "Maximum 10 secondary emails allowed": LL.secondaryEmail.limitReached(),
  };

  try {
    // Add the unverified email and send a code. Whether another account uses the
    // address is only checked after the code is verified (no email enumeration).
    await startSecondaryEmailVerification(event, locals.user.id, email);

    const verifyUrl = route("/[locale=locale]/settings/emails/verify", { locale: locals.locale });
    redirect(303, next ? `${verifyUrl}?next=${encodeURIComponent(next)}` : verifyUrl);
  } catch (err) {
    // Re-throw SvelteKit errors (redirect, error, etc.)
    if (isRedirect(err) || isHttpError(err)) {
      throw err;
    }
    // Use invalid.email() to attach error to the email field
    if (err instanceof Error) {
      const translated = errorTranslations[err.message] ?? err.message;
      return invalid(issue.email(translated));
    }
    return invalid(issue.email(LL.error.genericError()));
  }
});

/**
 * Hide the personal email prompt for a while
 */
export const dismissPersonalEmailPrompt = form(async () => {
  const event = getRequestEvent();
  if (!event.locals.user) {
    error(401, getLL(event.locals.locale).error.notAuthenticated());
  }
  dismissPersonalEmailPromptFor(event, event.locals.user.id);
});
