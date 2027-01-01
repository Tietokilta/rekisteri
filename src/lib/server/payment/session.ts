import { stripe } from "#lib/server/payment/index.js";
import * as table from "#lib/server/db/schema.js";
import { db } from "#lib/server/db/index.js";
import { and, eq, inArray, sql } from "drizzle-orm";
import { env } from "#lib/server/env.js";
import type { Locale } from "#lib/i18n/routing.js";
import Stripe from "stripe";
import { checkAutoApprovalEligibility } from "./auto-approval";
import { createAuditLog } from "#lib/server/audit.js";
import { decideMembers, lockMembers, MEMBER_DECISIONS } from "#lib/server/membership/decisions.js";
import { sendMemberEmail } from "#lib/server/emails/index.js";
import { getMembershipName } from "#lib/server/utils/membership.js";
import { getUserLocale } from "#lib/server/utils/user.js";
import { formatFullName, getDisplayFirstName } from "#lib/utils.js";

/**
 * Checks if a Stripe error is due to a non-existent customer.
 * This typically happens after migrating from Stripe sandbox to production,
 * where sandbox customer IDs are stored but no longer valid.
 *
 * Uses Stripe's own error types for proper type checking.
 */
function isNoSuchCustomerError(error: unknown): error is Stripe.errors.StripeInvalidRequestError {
  // Use instanceof to check if error is a Stripe invalid request error
  // This is more robust than checking constructor.name which can fail with minification
  return error instanceof Stripe.errors.StripeInvalidRequestError && error.message.includes("No such customer");
}

/**
 * Creates a new Stripe customer for the user and updates the database.
 * This is used when creating a checkout session and also when recovering from invalid customer IDs.
 */
async function createStripeCustomer(userId: string, email: string, name: string): Promise<string> {
  const customer = await stripe.customers.create({
    email,
    name,
    metadata: { userId },
  });

  await db.update(table.user).set({ stripeCustomerId: customer.id }).where(eq(table.user.id, userId));

  return customer.id;
}

/**
 * Handles the case where a stored Stripe customer ID is no longer valid in Stripe.
 * This nulls out the invalid ID in the database and creates a new customer.
 */
async function handleInvalidCustomerId(userId: string, invalidCustomerId: string): Promise<void> {
  console.error(
    `[Stripe Customer Recovery] Invalid customer ID detected: ${invalidCustomerId} for user ${userId}. ` +
      `This likely occurred due to a Stripe environment migration (sandbox -> production). ` +
      `Nulling the invalid customer ID and creating a new customer.`,
  );

  // Null out the invalid customer ID
  await db.update(table.user).set({ stripeCustomerId: null }).where(eq(table.user.id, userId));
}

/**
 * Creates a Stripe checkout session with automatic retry on invalid customer ID.
 * If the customer ID is invalid (e.g., after Stripe environment migration), it automatically
 * creates a new customer and retries the session creation.
 */
async function createCheckoutSessionWithRetry(
  userId: string,
  email: string,
  name: string,
  customerId: string,
  stripePriceId: string,
  locale: Locale,
  memberId: string,
): Promise<Stripe.Response<Stripe.Checkout.Session>> {
  const publicUrl = env.PUBLIC_URL;
  const sessionConfig: Stripe.Checkout.SessionCreateParams = {
    line_items: [
      {
        price: stripePriceId,
        quantity: 1,
      },
    ],
    mode: "payment",
    customer: customerId,
    success_url: `${publicUrl}/${locale}?stripeStatus=success`,
    cancel_url: `${publicUrl}/${locale}?stripeStatus=cancel`,
    metadata: { memberId },
  };

  try {
    return await stripe.checkout.sessions.create(sessionConfig);
  } catch (error) {
    // Handle case where stored customer ID is invalid (e.g., after Stripe environment migration)
    if (isNoSuchCustomerError(error)) {
      await handleInvalidCustomerId(userId, customerId);
      // Create a new customer and retry
      const newCustomerId = await createStripeCustomer(userId, email, name);
      // Retry session creation with new customer ID
      sessionConfig.customer = newCustomerId;
      return await stripe.checkout.sessions.create(sessionConfig);
    }
    // Re-throw other errors
    throw error;
  }
}

/**
 * Start and return a Stripe payment session. Creates a customer in Stripe if one does not exist for
 * the user and initializes a member relation.
 *
 * @see {@link https://docs.stripe.com/checkout/quickstart}
 */
export async function createSession(
  userId: string,
  membershipId: string,
  locale: Locale,
  description: string | null = null,
) {
  const membership = await db.query.membership.findFirst({
    where: { id: membershipId },
    with: { membershipType: true },
  });

  const user = await db.query.user.findFirst({
    where: { id: userId },
  });
  if (!membership || !user) {
    throw new Error("Membership or user not found");
  }
  assertMembershipCanBePurchased(membership);
  if (!membership.stripePriceId) {
    throw new Error("Membership has no Stripe price ID (legacy membership)");
  }

  let stripeCustomerId = user.stripeCustomerId;
  if (!stripeCustomerId) {
    // https://docs.stripe.com/api/customers/create
    stripeCustomerId = await createStripeCustomer(userId, user.email, formatFullName(user));
  }

  const memberId = crypto.randomUUID();

  // https://docs.stripe.com/api/checkout/sessions/create
  const session = await createCheckoutSessionWithRetry(
    userId,
    user.email,
    formatFullName(user),
    stripeCustomerId,
    membership.stripePriceId,
    locale,
    memberId,
  );
  await db.insert(table.member).values({
    id: memberId,
    userId: userId,
    membershipId: membershipId,
    stripeSessionId: session.id,
    status: "awaiting_payment",
    description,
  });

  return session;
}

async function loadAwaitingPaymentMember(memberId: string) {
  const member = await db.query.member.findFirst({
    where: { id: memberId },
    with: {
      membership: {
        with: { membershipType: true },
      },
      user: true,
    },
  });

  if (!member || member.status !== "awaiting_payment") {
    throw new Error("Member not found or not in awaiting_payment status");
  }

  return member;
}

type AwaitingPaymentMember = Awaited<ReturnType<typeof loadAwaitingPaymentMember>>;

function assertMembershipCanBePurchased(membership: AwaitingPaymentMember["membership"]): void {
  if (!membership.membershipType.purchasable) {
    throw new Error("This membership type is not available for purchase");
  }

  if (membership.endTime <= new Date()) {
    throw new Error("Cannot pay for an expired membership period");
  }
}

async function getReusableCheckoutUrl(stripeSessionId: string): Promise<string | null> {
  try {
    const existingSession = await stripe.checkout.sessions.retrieve(stripeSessionId);

    if (existingSession.status === "open" && existingSession.url) {
      return existingSession.url;
    }

    if (existingSession.payment_status === "paid") {
      throw new Error("Your payment is being processed. Your membership will be activated shortly.");
    }
  } catch (error) {
    if (error instanceof Error && error.message.includes("Your payment is being processed")) {
      throw error;
    }

    console.warn("Failed to retrieve existing Stripe session, creating new:", error);
  }

  return null;
}

async function getExistingCheckoutUrl(member: AwaitingPaymentMember): Promise<string | null> {
  return member.stripeSessionId ? await getReusableCheckoutUrl(member.stripeSessionId) : null;
}

async function ensureStripeCustomerForUser(user: NonNullable<AwaitingPaymentMember["user"]>): Promise<string> {
  return user.stripeCustomerId ?? (await createStripeCustomer(user.id, user.email, formatFullName(user)));
}

async function createReplacementCheckoutSession(member: AwaitingPaymentMember, locale: Locale, memberId: string) {
  const { membership, user } = member;

  if (!membership.stripePriceId) {
    throw new Error("Membership has no Stripe price ID");
  }

  if (!user) {
    throw new Error("Member has no associated user account");
  }

  const stripeCustomerId = await ensureStripeCustomerForUser(user);
  const session = await createCheckoutSessionWithRetry(
    user.id,
    user.email,
    formatFullName(user),
    stripeCustomerId,
    membership.stripePriceId,
    locale,
    memberId,
  );

  if (!session.url) {
    throw new Error("Stripe checkout session was created without a URL");
  }

  // A checkout for an application that was decided meanwhile would take money for nothing
  const updated = await db
    .update(table.member)
    .set({ stripeSessionId: session.id })
    .where(and(eq(table.member.id, memberId), eq(table.member.status, "awaiting_payment")))
    .returning({ id: table.member.id });
  if (updated.length === 0) {
    throw new Error("Member is no longer awaiting payment");
  }

  return session.url;
}

/**
 * Resume an existing payment session or create a new one if the old session has expired.
 * This is used when a user with "awaiting_payment" status wants to complete their payment.
 */
export async function resumeOrCreateSession(memberId: string, locale: Locale) {
  const member = await loadAwaitingPaymentMember(memberId);
  assertMembershipCanBePurchased(member.membership);

  const existingCheckoutUrl = await getExistingCheckoutUrl(member);
  if (existingCheckoutUrl) {
    return { url: existingCheckoutUrl, isNew: false };
  }

  const newCheckoutUrl = await createReplacementCheckoutSession(member, locale, memberId);
  return { url: newCheckoutUrl, isNew: true };
}

/**
 * @param {string} sessionId
 * @see {@link https://docs.stripe.com/checkout/fulfillment}
 */
export async function fulfillSession(sessionId: string) {
  const session = await stripe.checkout.sessions.retrieve(sessionId);
  if (session.payment_status === "unpaid") {
    return;
  }

  // Get memberId from session metadata - this is more reliable than stripeSessionId
  // because stripeSessionId can be overwritten if user retries payment
  const memberId = session.metadata?.memberId;
  if (!memberId) {
    console.error(`[fulfillSession] No memberId in session metadata for session ${sessionId}`);
    return;
  }

  const newStatus = await db.transaction(async (tx) => {
    // An account merge can change the user whose renewal history we check.
    await lockMembers(tx, [memberId]);
    const member = await tx.query.member.findFirst({
      where: { id: memberId },
      with: { membership: true },
    });
    if (!member) {
      console.error(`[fulfillSession] Paid session ${sessionId} belongs to no member`);
      return null;
    }

    const eligible = member.userId ? await checkAutoApprovalEligibility(tx, member.userId, member.membership) : false;
    const decision = eligible ? "renewByPayment" : "confirmPayment";
    const { changed } = await decideMembers(tx, [memberId], decision);
    if (changed.length === 0) {
      // Either a repeated event, or money for an application that was already decided or paid
      const [handled] = await tx
        .select({ id: table.auditLog.id })
        .from(table.auditLog)
        .where(
          and(
            eq(table.auditLog.targetId, memberId),
            inArray(table.auditLog.action, ["member.payment_received", "member.auto_approve"]),
            sql`${table.auditLog.metadata} ->> 'stripeSessionId' = ${sessionId}`,
          ),
        )
        .limit(1);
      if (!handled) {
        console.error(`[fulfillSession] Paid session ${sessionId} may need a refund: member ${memberId}`);
      }
      return null;
    }

    await createAuditLog(
      {
        action: eligible ? "member.auto_approve" : "member.payment_received",
        targetType: "member",
        targetId: memberId,
        metadata: {
          stripeSessionId: sessionId,
          ...(eligible && {
            reason: "renewal",
            membershipTypeId: member.membership.membershipTypeId,
            userId: member.userId,
          }),
        },
      },
      tx,
    );
    return MEMBER_DECISIONS[decision].to;
  });

  // Send appropriate email based on the status that was set
  // NOTE: Email sending is synchronous and adds ~200-500ms latency to webhook response.
  // This is acceptable because:
  // 1. Stripe retries failed webhooks automatically
  // 2. Phase 1 prioritizes simplicity over background job complexity
  // 3. Email failures are caught and logged without failing the transaction
  if (newStatus) {
    try {
      const memberWithDetails = await db.query.member.findFirst({
        where: { id: memberId },
        with: {
          user: true,
          membership: {
            with: { membershipType: true },
          },
        },
      });

      if (!memberWithDetails?.user) {
        return;
      }

      const userLocale = getUserLocale(memberWithDetails.user);

      if (newStatus === "active") {
        // Auto-approved (renewal): send membership renewed email immediately
        await sendMemberEmail({
          recipientEmail: memberWithDetails.user.email,
          emailType: "membership_renewed",
          metadata: {
            firstName: getDisplayFirstName(memberWithDetails.user),
            membershipName: getMembershipName(memberWithDetails.membership, userLocale),
            startDate: memberWithDetails.membership.startTime,
            endDate: memberWithDetails.membership.endTime,
          },
          locale: userLocale,
        });
      } else if (newStatus === "awaiting_approval" && session.amount_total && session.currency) {
        // Requires board approval: send payment success email
        await sendMemberEmail({
          recipientEmail: memberWithDetails.user.email,
          emailType: "payment_success",
          metadata: {
            membershipName: getMembershipName(memberWithDetails.membership, userLocale),
            amount: session.amount_total,
            currency: session.currency,
          },
          locale: userLocale,
        });
      }
    } catch (emailError) {
      // Log but don't fail the fulfillment if email fails
      console.error("[fulfillSession] Failed to send email:", emailError);
    }
  }
}

/**
 * @param {string} sessionId
 * @see {@link https://docs.stripe.com/checkout/fulfillment}
 */
export async function cancelSession(sessionId: string) {
  const session = await stripe.checkout.sessions.retrieve(sessionId);
  if (session.payment_status !== "unpaid") {
    return;
  }

  // Get memberId from session metadata - this is more reliable than stripeSessionId
  // because stripeSessionId can be overwritten if user retries payment
  const memberId = session.metadata?.memberId;
  if (!memberId) {
    console.error(`[cancelSession] No memberId in session metadata for session ${sessionId}`);
    return;
  }

  await db.transaction(async (tx) => {
    const [member] = await lockMembers(tx, [memberId]);
    // An older checkout running out says nothing about the one that replaced it
    if (member?.stripeSessionId !== sessionId) return;
    const { changed } = await decideMembers(tx, [memberId], "failCheckout");
    if (changed.length === 0) return;
    await createAuditLog(
      {
        action: "member.checkout_failed",
        targetType: "member",
        targetId: memberId,
        metadata: { stripeSessionId: sessionId },
      },
      tx,
    );
  });
}
