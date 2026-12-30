import { sql } from "drizzle-orm";
import {
  boolean,
  bytea,
  check,
  index,
  integer,
  json,
  jsonb,
  pgEnum,
  primaryKey,
  snakeCase,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import * as v from "valibot";

import {
  ADMIN_ROLE_VALUES,
  MEMBER_STATUS_VALUES,
  OIDC_GRANT_TYPE_VALUES,
  PREFERRED_LANGUAGE_VALUES,
} from "../../shared/enums";

export type LocalizedString = { fi: string; en: string };

const timestamps = {
  createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp({ withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdateFn(() => new Date()),
};

export const adminRoleEnum = pgEnum("admin_role", ADMIN_ROLE_VALUES);

export const adminRoleEnumSchema = v.picklist(ADMIN_ROLE_VALUES);

export const preferredLanguageEnum = pgEnum("preferred_language", PREFERRED_LANGUAGE_VALUES);

export const preferredLanguageEnumSchema = v.picklist(PREFERRED_LANGUAGE_VALUES);

export const memberStatusEnum = pgEnum("member_status", MEMBER_STATUS_VALUES);

export const memberStatusEnumSchema = v.picklist(MEMBER_STATUS_VALUES);

export const oidcGrantTypeEnum = pgEnum("oidc_grant_type", OIDC_GRANT_TYPE_VALUES);

export const oidcGrantTypeEnumSchema = v.picklist(OIDC_GRANT_TYPE_VALUES);

export const user = snakeCase.table("user", {
  id: text().primaryKey(),
  email: text().notNull().unique(),
  adminRole: adminRoleEnum().notNull().default("none"),
  firstNames: text(),
  lastName: text(),
  preferredName: text(),
  homeMunicipality: text(),
  preferredLanguage: preferredLanguageEnum().notNull().default("unspecified"),
  isAllowedEmails: boolean().notNull().default(false),
  stripeCustomerId: text(),
  qrToken: text().unique(), // Static QR token for member verification
  lastActiveAt: timestamp({ withTimezone: true }), // GDPR: tracks last user activity for cleanup
  ...timestamps,
});

export const session = snakeCase.table(
  "session",
  {
    id: text().primaryKey(),
    userId: text()
      .notNull()
      .references(() => user.id),
    expiresAt: timestamp({ withTimezone: true, mode: "date" }).notNull(),
    // When the user authenticated; OIDC reports it as auth_time
    createdAt: timestamp({ withTimezone: true, mode: "date" }).notNull().defaultNow(),
  },
  // Counting and ending a user's other sessions look them up by user
  (table) => [index("idx_session_user_id").on(table.userId)],
);

export const emailOTP = snakeCase.table("email_otp", {
  id: text().primaryKey(),
  code: text().notNull(),
  email: text().notNull(),
  expiresAt: timestamp({ withTimezone: true, mode: "date" }).notNull(),
});

export const passkey = snakeCase.table(
  "passkey",
  {
    id: text().primaryKey(), // credentialId from WebAuthn (base64url encoded)
    userId: text()
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    publicKey: text().notNull(), // Public key for verification (base64url encoded)
    counter: integer().notNull().default(0), // Signature counter for replay protection
    deviceName: text(), // User-friendly device name (e.g., "iPhone 15", "YubiKey 5")
    transports: json().$type<string[]>(), // Authenticator transports
    backedUp: boolean().notNull().default(false), // Whether passkey is synced (e.g., iCloud Keychain)
    lastUsedAt: timestamp({ withTimezone: true }),
    ...timestamps,
  },
  (table) => [index("idx_passkey_user_id").on(table.userId)],
);

export const secondaryEmail = snakeCase.table(
  "secondary_email",
  {
    id: text().primaryKey(),
    userId: text()
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    email: text().notNull(), // Uniqueness enforced via partial index on verified emails only
    domain: text().notNull(), // Extracted domain (e.g., "aalto.fi") for filtering
    verifiedAt: timestamp({ withTimezone: true }), // null if not yet verified
    expiresAt: timestamp({ withTimezone: true }), // null for domains that never expire
    ...timestamps,
  },
  (table) => [
    index("idx_secondary_email_user_id").on(table.userId),
    index("idx_secondary_email_domain").on(table.domain),
    // Each user can only have one record per email address
    uniqueIndex("unique_user_secondary_email").on(table.userId, table.email),
    // Partial unique index: only verified emails must be globally unique
    // This prevents email squatting - unverified emails don't block others
    uniqueIndex("unique_verified_secondary_email")
      .on(table.email)
      .where(sql`${table.verifiedAt} IS NOT NULL`),
  ],
);

/** A suggested merge an admin marked as "not the same person", so it isn't suggested again. */
export const userMergeDismissal = snakeCase.table(
  "user_merge_dismissal",
  {
    // The pair in canonical order: userAId < userBId (see canonicalUserPair)
    userAId: text()
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    userBId: text()
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    dismissedBy: text().references(() => user.id, { onDelete: "set null" }),
    dismissedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.userAId, table.userBId] }),
    index("idx_user_merge_dismissal_user_b").on(table.userBId),
  ],
);

export const userGroup = snakeCase.table(
  "user_group",
  {
    id: text().primaryKey(),
    slug: text().notNull().unique(),
    displayName: text().notNull(),
    description: text(),
    archivedAt: timestamp({ withTimezone: true }),
    ...timestamps,
  },
  (table) => [
    check("user_group_slug_format", sql`${table.slug} ~ '^[a-z0-9]+([._-][a-z0-9]+)*$'`),
    check("user_group_display_name", sql`${table.displayName} ~ '[^[:space:]]'`),
  ],
);

export const groupAssignment = snakeCase.table(
  "group_assignment",
  {
    id: text().primaryKey(),
    userId: text()
      .notNull()
      .references(() => user.id),
    groupId: text()
      .notNull()
      .references(() => userGroup.id),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("group_assignment_group_user_unique").on(table.groupId, table.userId),
    index("idx_group_assignment_user_id").on(table.userId),
  ],
);

export const groupInclusion = snakeCase.table(
  "group_inclusion",
  {
    id: text().primaryKey(),
    parentGroupId: text()
      .notNull()
      .references(() => userGroup.id),
    childGroupId: text()
      .notNull()
      .references(() => userGroup.id),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("group_inclusion_parent_child_unique").on(table.parentGroupId, table.childGroupId),
    index("idx_group_inclusion_child").on(table.childGroupId),
    check("group_inclusion_not_self", sql`${table.parentGroupId} <> ${table.childGroupId}`),
  ],
);

export const membershipType = snakeCase.table("membership_type", {
  id: text().primaryKey(),
  name: jsonb("name").$type<LocalizedString>().notNull(),
  description: jsonb("description").$type<LocalizedString>(),
  purchasable: boolean().notNull().default(true),
  ...timestamps,
});

export const membership = snakeCase.table(
  "membership",
  {
    id: text().primaryKey(),
    membershipTypeId: text()
      .notNull()
      .references(() => membershipType.id),
    stripePriceId: text(), // null for legacy memberships (pre-2025)
    startTime: timestamp({ withTimezone: true, mode: "date" }).notNull(),
    endTime: timestamp({ withTimezone: true, mode: "date" }).notNull(),
    requiresStudentVerification: boolean().notNull().default(false),
  },
  (table) => [uniqueIndex("membership_type_start_unique").on(table.membershipTypeId, table.startTime)],
);

export const member = snakeCase.table(
  "member",
  {
    id: text().primaryKey(),
    userId: text().references(() => user.id),
    organizationName: text(),
    membershipId: text()
      .notNull()
      .references(() => membership.id),
    status: memberStatusEnum().notNull(),
    stripeSessionId: text(),
    description: text(),
    ...timestamps,
  },
  (table) => [
    // A member must have either userId (individual) or organizationName (association), not both
    check(
      "member_user_or_org",
      sql`(${table.userId} IS NOT NULL AND ${table.organizationName} IS NULL) OR (${table.userId} IS NULL AND ${table.organizationName} IS NOT NULL)`,
    ),
    index("member_user_id_idx").on(table.userId),
    index("member_membership_id_idx").on(table.membershipId),
    index("member_status_idx").on(table.status),
  ],
);

export const auditLog = snakeCase.table("audit_log", {
  id: text().primaryKey(),
  userId: text().references(() => user.id),
  action: text().notNull(),
  targetType: text(),
  targetId: text(),
  metadata: json(),
  ipAddress: text(),
  userAgent: text(),
  ...timestamps,
});

export const meeting = snakeCase.table("meeting", {
  id: text().primaryKey(),
  title: text().notNull(),
  scheduledStartsAt: timestamp({ withTimezone: true }),
  startsAt: timestamp({ withTimezone: true }),
  closedAt: timestamp({ withTimezone: true }),
  createdBy: text().references(() => user.id, { onDelete: "set null" }),
  ...timestamps,
});

export const meetingRecess = snakeCase.table(
  "meeting_recess",
  {
    id: text().primaryKey(),
    meetingId: text()
      .notNull()
      .references(() => meeting.id),
    mode: text().$type<"track_exits" | "reset_all">().notNull(),
    startedAt: timestamp({ withTimezone: true }).notNull(),
    endedAt: timestamp({ withTimezone: true }),
    cancelledAt: timestamp({ withTimezone: true }),
    startedBy: text().references(() => user.id, { onDelete: "set null" }),
    endedBy: text().references(() => user.id, { onDelete: "set null" }),
    cancelledBy: text().references(() => user.id, { onDelete: "set null" }),
  },
  (table) => [
    uniqueIndex("meeting_recess_one_open")
      .on(table.meetingId)
      .where(sql`${table.endedAt} IS NULL AND ${table.cancelledAt} IS NULL`),
    index("meeting_recess_meeting_idx").on(table.meetingId, table.startedAt),
    check("meeting_recess_mode_check", sql`${table.mode} IN ('track_exits', 'reset_all')`),
    check("meeting_recess_end_check", sql`${table.endedAt} IS NULL OR ${table.endedAt} >= ${table.startedAt}`),
  ],
);

export const meetingAttendee = snakeCase.table(
  "meeting_attendee",
  {
    id: text().primaryKey(),
    meetingId: text()
      .notNull()
      .references(() => meeting.id),
    userId: text().references(() => user.id, { onDelete: "set null" }),
    displayName: text().notNull(),
    membershipTypeId: text(), // Latest checked-in type; each entry has its own snapshot
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("meeting_attendee_user_unique")
      .on(table.meetingId, table.userId)
      .where(sql`${table.userId} IS NOT NULL`),
    index("meeting_attendee_meeting_idx").on(table.meetingId),
  ],
);

export const meetingAttendanceEvent = snakeCase.table(
  "meeting_attendance_event",
  {
    id: text().primaryKey(), // Client-generated UUID so retries record the action once
    meetingId: text()
      .notNull()
      .references(() => meeting.id),
    attendeeId: text()
      .notNull()
      .references(() => meetingAttendee.id),
    actorId: text().references(() => user.id, { onDelete: "set null" }),
    direction: text().$type<"in" | "out">().notNull(),
    source: text().$type<"manual" | "scan" | "correction">().notNull(),
    membershipTypeId: text(), // Snapshot at entry
    note: text(),
    effectiveAt: timestamp({ withTimezone: true }).notNull(),
    recordedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("meeting_event_meeting_time_idx").on(table.meetingId, table.effectiveAt),
    index("meeting_event_attendee_time_idx").on(table.attendeeId, table.effectiveAt),
    check("meeting_event_direction_check", sql`${table.direction} IN ('in', 'out')`),
    check("meeting_event_source_check", sql`${table.source} IN ('manual', 'scan', 'correction')`),
  ],
);

export const meetingAttendanceEventCorrection = snakeCase.table(
  "meeting_attendance_event_correction",
  {
    id: text().primaryKey(),
    eventId: text()
      .notNull()
      .references(() => meetingAttendanceEvent.id),
    revision: integer().notNull(),
    actorId: text().references(() => user.id, { onDelete: "set null" }),
    attendeeId: text()
      .notNull()
      .references(() => meetingAttendee.id),
    direction: text().$type<"in" | "out">().notNull(),
    effectiveAt: timestamp({ withTimezone: true }).notNull(),
    membershipTypeId: text(),
    voided: boolean().notNull(),
    reason: text().notNull(),
    recordedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("meeting_event_correction_revision_unique").on(table.eventId, table.revision),
    check("meeting_event_correction_direction_check", sql`${table.direction} IN ('in', 'out')`),
    check("meeting_event_correction_reason_check", sql`length(trim(${table.reason})) > 0`),
  ],
);

export const appCustomization = snakeCase.table(
  "app_customization",
  {
    id: integer().primaryKey(),
    accentColor: text(),
    organizationName: jsonb().$type<LocalizedString>().notNull(),
    organizationLegalName: jsonb().$type<LocalizedString>().notNull(),
    appName: jsonb().$type<LocalizedString>().notNull(),
    logo: bytea(),
    logoDark: bytea(),
    favicon: bytea(),
    faviconDark: bytea(),
    businessId: text().notNull(),
    overseerContact: text().notNull(),
    overseerAddress: text().notNull(),
    privacyPolicy: jsonb().$type<LocalizedString>().notNull(),
    organizationRulesUrl: jsonb().$type<LocalizedString>().notNull(),
    memberResignRule: text().notNull(),
    memberResignDefaultReason: jsonb().$type<LocalizedString>().notNull(),
    ...timestamps,
  },
  (table) => [
    check("app_customization_singleton", sql`${table.id} = 1`),
    check("app_customization_logo_size", sql`octet_length(${table.logo}) <= ${64 * 1024}`),
    check("app_customization_logo_dark_size", sql`octet_length(${table.logoDark}) <= ${64 * 1024}`),
    check("app_customization_favicon_size", sql`octet_length(${table.favicon}) <= ${32 * 1024}`),
    check("app_customization_favicon_dark_size", sql`octet_length(${table.faviconDark}) <= ${32 * 1024}`),
  ],
);

export const oidcClient = snakeCase.table(
  "oidc_client",
  {
    clientId: text().primaryKey(),
    clientSecret: text().notNull(),
    type: oidcGrantTypeEnum().notNull().default("authorization_code"),
    name: text().notNull(),
    redirectUris: jsonb().$type<string[]>().notNull().default([]),
    // Only users with an active membership can sign in
    requireActiveMembership: boolean().notNull().default(false),
    // NULL disables the group check. A missing or archived group cannot satisfy it.
    requiredGroupIds: text().array(),
    sharedGroupIds: text().array().notNull().default([]),
    scopes: jsonb().$type<string[]>().notNull().default([]),
    ...timestamps,
  },
  (table) => [check("oidc_client_required_group_ids", sql`cardinality(${table.requiredGroupIds}) > 0`)],
);

export const oidcConsent = snakeCase.table(
  "oidc_consent",
  {
    id: text().primaryKey(),
    userId: text()
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    clientId: text()
      .notNull()
      .references(() => oidcClient.clientId, { onDelete: "cascade" }),
    approvedGroupIds: text().array().notNull().default([]),
    // Scopes the user has approved for this client; anything beyond them needs consent again
    scopes: jsonb().$type<string[]>().notNull().default([]),
    ...timestamps,
  },
  (table) => [
    uniqueIndex("unique_user_client_consent").on(table.userId, table.clientId),
    index("idx_oidc_consent_user_id").on(table.userId),
    index("idx_oidc_consent_client_id").on(table.clientId),
  ],
);

export const oidcEntity = snakeCase.table(
  "oidc_entity",
  {
    id: text().primaryKey(), // Interaction, refresh_token, authorization_code, Session, or Grant JTI
    kind: text(),
    uid: text(),
    grantId: text(),
    userId: text().references(() => user.id, { onDelete: "cascade" }),
    payload: jsonb().$type<Record<string, unknown>>().notNull(),
    consentId: text().references(() => oidcConsent.id, { onDelete: "cascade" }),
    clientId: text().references(() => oidcClient.clientId, { onDelete: "cascade" }),
    expiresAt: timestamp({ withTimezone: true, mode: "date" }),
    ...timestamps,
  },
  (table) => [
    index("idx_oidc_entity_uid").on(table.uid),
    index("idx_oidc_entity_grant_id").on(table.grantId),
    index("idx_oidc_entity_user_client").on(table.userId, table.clientId),
    index("idx_oidc_entity_consent_id").on(table.consentId),
    index("idx_oidc_entity_client_id").on(table.clientId),
    index("idx_oidc_entity_expires_at").on(table.expiresAt),
  ],
);

export type Member = typeof member.$inferSelect;

export type MemberStatus = v.InferOutput<typeof memberStatusEnumSchema>;

export type PreferredLanguage = v.InferOutput<typeof preferredLanguageEnumSchema>;

export type AdminRole = v.InferOutput<typeof adminRoleEnumSchema>;

export type MembershipType = typeof membershipType.$inferSelect;

export type Membership = typeof membership.$inferSelect;

export type EmailOTP = typeof emailOTP.$inferSelect;

export type Session = typeof session.$inferSelect;

export type User = typeof user.$inferSelect;

export type AuditLog = typeof auditLog.$inferSelect;

export type Passkey = typeof passkey.$inferSelect;

export type SecondaryEmail = typeof secondaryEmail.$inferSelect;

export type AppCustomization = typeof appCustomization.$inferSelect;

export type OidcClient = typeof oidcClient.$inferSelect;

export type OidcConsent = typeof oidcConsent.$inferSelect;

export type OidcEntity = typeof oidcEntity.$inferSelect;

export type OidcGrantType = v.InferOutput<typeof oidcGrantTypeEnumSchema>;
