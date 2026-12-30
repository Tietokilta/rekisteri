import type { TranslationFunctions } from "#lib/i18n/i18n-types.js";
import type { AppCustomization } from "#lib/server/db/schema.js";

export type EmailType =
  | "otp"
  | "payment_success"
  | "membership_approved"
  | "membership_renewed"
  | "member_deemed_resigned";

interface EmailContent {
  subject: string;
  text: string;
  html?: string; // Optional for future
}

type EmailTemplateCustomizations = Pick<AppCustomization, "overseerContact">;

export interface EmailTemplate<TMetadata = Record<string, unknown>> {
  type: EmailType;

  // Generate email content
  render(
    locale: "fi" | "en",
    metadata: TMetadata,
    LL: TranslationFunctions,
    organizationName: string,
    customizations?: EmailTemplateCustomizations,
  ): EmailContent;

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

interface DeemedResignedMembershipPeriod {
  name: string;
  startDate: Date;
  endDate: Date;
}

export interface MemberDeemedResignedMetadata {
  firstName: string;
  memberships: DeemedResignedMembershipPeriod[];
  decisionDate: Date;
  reason?: string;
}
