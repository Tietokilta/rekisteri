import { env } from "#lib/server/env.js";
import { route } from "#lib/ROUTES.js";
import type { AccountMergedMetadata, EmailTemplate } from "../types";

// When and roughly where the merge happened, like "28.11.2026 klo 19.42 (Firefox, Android)"
function mergedWhen(locale: "fi" | "en", { mergedAt, device }: AccountMergedMetadata) {
  const time = new Intl.DateTimeFormat(`${locale}-FI`, {
    dateStyle: locale === "fi" ? "short" : "medium",
    timeStyle: "short",
    timeZone: "Europe/Helsinki",
  }).format(mergedAt);
  return device ? `${time} (${device})` : time;
}

function url(path: string) {
  return new URL(path, env.PUBLIC_URL).href;
}

// A section of the account settings page, e.g. #emails
function accountUrl(locale: "fi" | "en", section: "emails" | "passkeys") {
  return url(`${route("/[locale=locale]/settings/account", { locale })}#${section}`);
}

/** To the account's primary address: another address can now sign in to it. */
export const accountMergedOwnerTemplate: EmailTemplate<AccountMergedMetadata> = {
  type: "account_merged_owner",

  render(locale, metadata, LL, organizationName) {
    return {
      subject: LL.emails.accountMergedOwner.subject({ organizationName }),
      text: LL.emails.accountMergedOwner.body({
        movedEmail: metadata.movedEmail,
        accountEmail: metadata.accountEmail,
        when: mergedWhen(locale, metadata),
        emailsUrl: accountUrl(locale, "emails"),
        passkeysUrl: accountUrl(locale, "passkeys"),
        contactEmail: metadata.contactEmail,
        organizationName,
      }),
    };
  },
};

/** To the moved address: it now signs in to the other account, and its own account is gone. */
export const accountMergedMovedTemplate: EmailTemplate<AccountMergedMetadata> = {
  type: "account_merged_moved",

  render(locale, metadata, LL, organizationName) {
    return {
      subject: LL.emails.accountMergedMoved.subject({ organizationName }),
      text: LL.emails.accountMergedMoved.body({
        movedEmail: metadata.movedEmail,
        accountEmail: metadata.accountEmail,
        when: mergedWhen(locale, metadata),
        emailsUrl: accountUrl(locale, "emails"),
        contactEmail: metadata.contactEmail,
        organizationName,
      }),
    };
  },
};
