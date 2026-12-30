import type { PageServerLoad } from "./$types";
import { db } from "#lib/server/db/index.js";
import { getPurchasableMemberships } from "#lib/server/membership/eligibility.js";
import { stripe } from "#lib/server/payment/index.js";

// Share in-flight lookups and avoid calling Stripe on every anonymous page view.
async function readPrice(id: string) {
  try {
    const price = await stripe.prices.retrieve(id, {}, { timeout: 4000, maxNetworkRetries: 0 });
    if (!price.active || price.unit_amount === null) return null;
    return { cents: price.unit_amount, currency: price.currency };
  } catch (error) {
    console.error("Could not load a membership price", id, error);
    return null;
  }
}

const prices = new Map<string, { expires: number; price: ReturnType<typeof readPrice> }>();

function publicPrice(id: string) {
  const cached = prices.get(id);
  if (cached && cached.expires > Date.now()) return cached.price;
  const price = readPrice(id);
  prices.set(id, { expires: Date.now() + 60_000, price });
  void price.then((value) => {
    if (!value) prices.delete(id);
  });
  return price;
}

export const load: PageServerLoad = async ({ locals }) => {
  const offers = await getPurchasableMemberships(db, locals.user?.id ?? null);
  const memberships = await Promise.all(
    offers.map(async ({ id, membershipType, stripePriceId, requiresStudentVerification, startTime, endTime }) => ({
      id,
      name: membershipType.name,
      description: membershipType.description,
      requiresStudentVerification,
      startTime,
      endTime,
      price: stripePriceId ? await publicPrice(stripePriceId) : null,
    })),
  );
  memberships.sort(
    (a, b) =>
      a.startTime.getTime() - b.startTime.getTime() ||
      Number(b.requiresStudentVerification) - Number(a.requiresStudentVerification) ||
      (a.price?.cents ?? Infinity) - (b.price?.cents ?? Infinity) ||
      a.name.fi.localeCompare(b.name.fi, "fi"),
  );
  const periods = Map.groupBy(memberships, (m) => `${m.startTime.getTime()}-${m.endTime.getTime()}`);
  return { periods: [...periods.values()], signedIn: !!locals.user };
};
