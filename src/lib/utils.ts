import { OIDC_SCOPES, ALL_CLAIMS } from "#lib/shared/oidc.js";
import { type ClassValue, clsx } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/**
 * Light-dismiss fallback for native `<dialog closedby="any">` in browsers without `closedBy` support.
 * Requires both press and release outside the dialog box so drag-out selections do not dismiss it.
 */
export function lightDismissDialog(dialog: HTMLDialogElement) {
  if ("closedBy" in HTMLDialogElement.prototype) return;

  const isOutside = (e: PointerEvent) => {
    const r = dialog.getBoundingClientRect();
    return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
  };

  let pressedOutside = false;
  const onPointerDown = (e: PointerEvent) => {
    pressedOutside = isOutside(e);
  };
  const onPointerUp = (e: PointerEvent) => {
    if (pressedOutside && isOutside(e)) dialog.close();
    pressedOutside = false;
  };

  dialog.addEventListener("pointerdown", onPointerDown);
  dialog.addEventListener("pointerup", onPointerUp);
  return () => {
    dialog.removeEventListener("pointerdown", onPointerDown);
    dialog.removeEventListener("pointerup", onPointerUp);
  };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type WithoutChild<T> = T extends { child?: any } ? Omit<T, "child"> : T;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type WithoutChildren<T> = T extends { children?: any } ? Omit<T, "children"> : T;
export type WithoutChildrenOrChild<T> = WithoutChildren<WithoutChild<T>>;
export type WithElementRef<T, U extends HTMLElement = HTMLElement> = T & {
  ref?: U | null;
};

export type NonEmptyArray<T> = [T, ...T[]];
export const isNonEmpty = <T>(arr: T[] | undefined | null): arr is NonEmptyArray<T> => {
  return Array.isArray(arr) && arr.length > 0;
};

/**
 * Format a user's full name from first names and last name.
 * Returns the email as fallback if no name parts are available.
 */
export function formatFullName(
  user: { firstNames?: string | null; lastName?: string | null; email?: string | null },
  fallback?: string,
): string {
  const name = [user.firstNames, user.lastName].filter(Boolean).join(" ");
  return name || fallback || user.email || "";
}

/**
 * Format the name a user goes by: their preferred name, or their first names if none is set, and last name.
 * Returns the email as fallback if no name parts are available.
 */
export function formatDisplayName(
  user: { firstNames?: string | null; lastName?: string | null; preferredName?: string | null; email?: string | null },
  fallback?: string,
): string {
  return formatFullName({ ...user, firstNames: user.preferredName || user.firstNames }, fallback);
}

/**
 * Get a display-friendly first name for a user: their preferred name, or their first given name.
 * Falls back to the email prefix (part before @) if no first name is set.
 */
export function getDisplayFirstName(user: {
  firstNames?: string | null;
  preferredName?: string | null;
  email: string;
}): string {
  const firstName = user.preferredName || user.firstNames?.split(" ", 1)[0];
  return firstName || user.email.split("@", 1)[0] || user.email;
}

/**
 * Format a price in cents to a localized currency string using Intl.NumberFormat.
 */
export function formatPrice(priceCents: number, currency: string, locale: string): string {
  return new Intl.NumberFormat(locale, {
    style: "currency",
    currency: currency.toUpperCase(),
  }).format(priceCents / 100);
}

/* eslint-disable no-restricted-properties -- these are the canonical date formatting helpers that enforce locale-FI */

/**
 * Format a single date using Finnish locale conventions (e.g., "1.8.2024").
 * Always uses locale-FI to ensure Finnish date formatting regardless of UI language.
 */
export function formatDate(date: Date, locale: string): string {
  return date.toLocaleDateString(`${locale}-FI`);
}

/**
 * Format a date with time using Finnish locale conventions.
 * Always uses locale-FI to ensure Finnish date formatting regardless of UI language.
 */
export function formatDateTime(date: Date, locale: string): string {
  return date.toLocaleString(`${locale}-FI`);
}

/**
 * Format a date with time compactly, without year or seconds (e.g., "28.9. klo 20.23").
 * Always uses locale-FI to ensure Finnish date formatting regardless of UI language.
 */
export function formatShortDateTime(date: Date, locale: string): string {
  return date.toLocaleString(`${locale}-FI`, { day: "numeric", month: "numeric", hour: "2-digit", minute: "2-digit" });
}

/**
 * Format a date range to a localized string (e.g., "1.8.2024 – 31.7.2025").
 */
export function formatDateRange(start: Date, end: Date, locale: string): string {
  const startStr = start.toLocaleDateString(`${locale}-FI`, { day: "numeric", month: "numeric", year: "numeric" });
  const endStr = end.toLocaleDateString(`${locale}-FI`, { day: "numeric", month: "numeric", year: "numeric" });
  return `${startStr} – ${endStr}`;
}

/**
 * Format a date range without year on start date (e.g., "1.8. – 31.7.2025").
 * Useful when the year is already displayed elsewhere (e.g., in a group header).
 */
export function formatShortDateRange(start: Date, end: Date, locale: string): string {
  const startStr = start.toLocaleDateString(`${locale}-FI`, { day: "numeric", month: "numeric" });
  const endStr = end.toLocaleDateString(`${locale}-FI`, { day: "numeric", month: "numeric", year: "numeric" });
  return `${startStr} – ${endStr}`;
}

export function formatMembershipPeriod(period: { startTime: Date; endTime: Date }, locale: string) {
  const format = new Intl.DateTimeFormat(locale === "fi" ? "fi-FI" : "en-GB", {
    timeZone: "Europe/Helsinki",
    day: "numeric",
    month: locale === "fi" ? "numeric" : "short",
    year: "numeric",
  });
  return format.format(period.startTime) + " – " + format.format(period.endTime);
}

/* eslint-enable no-restricted-properties */

/**
 * Normalize an email address: remove all whitespace and lowercase.
 */
export function normalizeEmail(email: string): string {
  return email.replaceAll(/\s/g, "").toLowerCase();
}

/**
 * Match a search query against a set of fields token by token. Every
 * whitespace-separated token of the query must appear in at least one field.
 */
export function matchesSearchTokens(query: string, fields: (string | null | undefined)[]): boolean {
  const tokens = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return true;

  const haystack = fields.filter(Boolean).join(" ").toLowerCase();
  return tokens.every((token) => haystack.includes(token));
}

/**
 * Returns all claim keys associated with the provided OIDC scopes or claim names.
 */
export function getClaimsForScopes(scopes: readonly string[] | string[] | undefined | null): string[] {
  if (!scopes || !Array.isArray(scopes)) return [];
  const claims = new Set<string>();
  for (const scope of scopes) {
    const scopeDef = OIDC_SCOPES.find((s) => s.key === scope);
    if (scopeDef) {
      for (const c of scopeDef.claims) {
        claims.add(c);
      }
    } else {
      const claimDef = ALL_CLAIMS.find((c) => c.key === scope);
      claims.add(claimDef ? claimDef.key : scope);
    }
  }
  return Array.from(claims);
}

/**
 * Extract a user-facing error message from a SvelteKit remote command/form rejection.
 */
export function remoteErrorMessage(cause: unknown, fallback: string): string {
  if (cause && typeof cause === "object" && "body" in cause) {
    const body = (cause as { body?: { message?: unknown } }).body;
    if (typeof body?.message === "string" && body.message.length > 0) return body.message;
  }
  if (cause && typeof cause === "object" && "message" in cause) {
    const message = (cause as { message?: unknown }).message;
    if (typeof message === "string" && message.length > 0) return message;
  }
  return fallback;
}
