import { stripe } from "#lib/server/payment/index.js";
import { env } from "#lib/server/env.js";
import { cancelSession, fulfillSession } from "#lib/server/payment/session.js";
import type { RequestEvent } from "./$types";

const endpointSecret = env.STRIPE_WEBHOOK_SECRET;

export async function POST({ request }: RequestEvent) {
  try {
    const rawBody = await request.text();
    const signature = request.headers.get("stripe-signature");

    if (!signature) {
      console.error("[Webhook] Missing signature header");
      return Response.json({ message: "Missing webhook signature header" }, { status: 400 });
    }

    let event;
    try {
      // Stripe's constructEvent includes timestamp verification with 300s tolerance
      // to prevent replay attacks
      event = stripe.webhooks.constructEvent(rawBody, signature, endpointSecret);
    } catch (err) {
      console.error("[Webhook] Signature verification failed:", err);
      return Response.json({ message: "Webhook signature verification failed" }, { status: 400 });
    }

    // Repeated events are harmless: only a member who is still awaiting payment changes
    if (event.type === "checkout.session.async_payment_succeeded" || event.type === "checkout.session.completed") {
      await fulfillSession(event.data.object.id);
      console.log(`[Webhook] Successfully fulfilled session: ${event.data.object.id}`);
    } else if (event.type === "checkout.session.async_payment_failed" || event.type === "checkout.session.expired") {
      await cancelSession(event.data.object.id);
      console.log(`[Webhook] Successfully cancelled session: ${event.data.object.id}`);
    }

    return Response.json({ received: true });
  } catch (error) {
    // Stripe only retries when it gets an error status
    console.error("[Webhook] Processing failed, waiting for Stripe to retry:", error);
    return Response.json({ error: "Webhook processing error" }, { status: 500 });
  }
}
