import type { TranslationFunctions } from "#lib/i18n/i18n-types.js";

export type EmailType =
  | "otp"
  | "payment_success"
  | "membership_approved"
  | "membership_renewed"
  | "account_merged_owner"
  | "account_merged_moved";

export interface EmailContent {
  subject: string;
  text: string;
  html?: string; // Optional for future
}

export interface EmailTemplate<TMetadata = Record<string, unknown>> {
  type: EmailType;

  // Generate email content
  render(locale: "fi" | "en", metadata: TMetadata, LL: TranslationFunctions, organizationName: string): EmailContent;

  // For future: batching, deduplication config
  // (keep interface extensible but don't implement yet)
}

// Specific metadata types
export interface OTPMetadata {
  code: string;
}

export interface PaymentSuccessMetadata {
  membershipName: string;
  amount: number;
  currency: string;
}

export interface MembershipApprovedMetadata {
  firstName: string;
  membershipName: string;
  startDate: Date;
  endDate: Date;
}

export interface AccountMergedMetadata {
  // The address of the removed account, now a sign-in address of the other one
  movedEmail: string;
  // The primary email of the account it moved to
  accountEmail: string;
  // Who to contact if the user didn't do this
  contactEmail: string;
  mergedAt: Date;
  // Rough browser and OS of the request, like "Firefox, Android", or null if unknown
  device: string | null;
}
