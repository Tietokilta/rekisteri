import { db } from "#lib/server/db/index.js";
import * as table from "#lib/server/db/schema.js";
import { and, inArray, isNull, like, lt, or } from "drizzle-orm";

/**
 * Clean up expired sessions, OTP codes, and OIDC tokens from the database.
 * This prevents database bloat and ensures GDPR compliance by not
 * retaining unnecessary authentication data.
 */
export async function cleanupExpiredTokens(): Promise<void> {
  const now = new Date();

  try {
    // Delete expired email OTP codes
    const deletedOTPs = await db
      .delete(table.emailOTP)
      .where(lt(table.emailOTP.expiresAt, now))
      .returning({ id: table.emailOTP.id });

    // Delete expired sessions
    const deletedSessions = await db
      .delete(table.session)
      .where(lt(table.session.expiresAt, now))
      .returning({ id: table.session.id });

    // Delete unverified secondary emails with no activity for 24 hours
    // OTP expires after 10 minutes, so any unverified email idle for 24h is abandoned.
    // Uses updatedAt (not createdAt) so re-adding an email resets the clock.
    const oneDayAgo = new Date(now.getTime() - 24 * 60 * 60 * 1000);
    const deletedUnverifiedEmails = await db
      .delete(table.secondaryEmail)
      .where(and(isNull(table.secondaryEmail.verifiedAt), lt(table.secondaryEmail.updatedAt, oneDayAgo)))
      .returning({ id: table.secondaryEmail.id });

    // Delete expired OIDC entities (tokens, interactions, sessions, codes)
    const deletedEntities = await db
      .delete(table.oidcEntity)
      .where(lt(table.oidcEntity.expiresAt, now))
      .returning({ id: table.oidcEntity.id });

    console.log(
      `[DB Cleanup] Removed ${deletedOTPs.length} expired OTP codes, ${deletedSessions.length} expired sessions, ${deletedUnverifiedEmails.length} unverified secondary emails and ${deletedEntities.length} expired OIDC entities.`,
    );
  } catch (error) {
    console.error("[DB Cleanup] Error during cleanup:", error);
    throw error;
  }
}

/**
 * Retention policy for audit logs
 * Different log categories have different retention requirements based on:
 * - Finnish Accounting Act (Kirjanpitolaki): 6-10 years for financial records
 * - GDPR: Data minimization for security logs
 * - Best practices: Accountability for administrative actions
 */
interface RetentionPolicy {
  pattern: string;
  days: number;
  description: string;
}

const RETENTION_POLICIES: RetentionPolicy[] = [
  {
    pattern: "auth.",
    days: 180, // 6 months
    description: "Security and authentication events",
  },
  {
    pattern: "oidc_",
    days: 180, // 6 months
    description: "OIDC security and authorization events",
  },
  {
    pattern: "member.",
    days: 2555, // ~7 years
    description: "Financial and membership events (accounting compliance)",
  },
  {
    pattern: "membership.",
    days: 2555, // ~7 years
    description: "Membership product events (accounting compliance)",
  },
  {
    pattern: "user.",
    days: 1095, // 3 years
    description: "User data changes and administrative actions",
  },
  {
    pattern: "group", // group.*, group_assignment.* and group_inclusion.*
    days: 1095,
    description: "Group and assignment changes",
  },
];

/**
 * Clean up old audit logs based on retention policies.
 * Different log types have different retention requirements:
 * - Security logs (auth.*): 180 days (6 months) - GDPR minimization
 * - Financial/membership logs (member.*, membership.*): 2555 days (~7 years) - Finnish Accounting Act
 * - Administrative changes (user.*, group.*, group_assignment.*): 1095 days (3 years)
 *
 * Action prefixes determine retention period automatically.
 */
export async function cleanupOldAuditLogs(): Promise<void> {
  try {
    let totalDeleted = 0;

    for (const policy of RETENTION_POLICIES) {
      const cutoffDate = new Date();
      cutoffDate.setDate(cutoffDate.getDate() - policy.days);

      const deletedLogs = await db
        .delete(table.auditLog)
        .where(and(lt(table.auditLog.createdAt, cutoffDate), like(table.auditLog.action, `${policy.pattern}%`)))
        .returning({ id: table.auditLog.id });

      totalDeleted += deletedLogs.length;

      console.log(
        `[DB Cleanup] Removed ${deletedLogs.length} ${policy.description} ` +
          `older than ${policy.days} days (${policy.pattern}*)`,
      );
    }

    console.log(`[DB Cleanup] Total audit logs removed: ${totalDeleted}`);
  } catch (error) {
    console.error("[DB Cleanup] Error during audit log cleanup:", error);
    throw error;
  }
}

const YEARS_IN_MS = 1000 * 60 * 60 * 24 * 365;

/**
 * Clean up inactive users from the database for GDPR compliance.
 * Users who haven't been active for the specified number of years will be deleted
 * along with all their associated data.
 *
 * A user is considered inactive if:
 * - lastActiveAt is older than the retention period, OR
 * - lastActiveAt is null AND createdAt is older than the retention period
 *
 * Retention period set to 7 years to match the longest audit log retention
 * requirement (financial/membership events per Finnish Accounting Act).
 *
 * @param retentionYears - Number of years of inactivity before cleanup (default: 7)
 */
export async function cleanupInactiveUsers(retentionYears: number = 7): Promise<void> {
  const cutoffDate = new Date(Date.now() - retentionYears * YEARS_IN_MS);

  try {
    // Find inactive users
    const inactiveUsers = await db
      .select({ id: table.user.id, email: table.user.email })
      .from(table.user)
      .where(
        or(
          // lastActiveAt is set and older than cutoff
          and(lt(table.user.lastActiveAt, cutoffDate)),
          // lastActiveAt is null and createdAt is older than cutoff (legacy users)
          and(isNull(table.user.lastActiveAt), lt(table.user.createdAt, cutoffDate)),
        ),
      );

    if (inactiveUsers.length === 0) {
      console.log("[GDPR Cleanup] No inactive users to clean up");
      return;
    }

    const userIds = inactiveUsers.map((u) => u.id);

    // Use transaction to ensure all deletions succeed or none do
    await db.transaction(async (tx) => {
      // Delete related records that don't have CASCADE on delete
      // (passkey and secondaryEmail have CASCADE and will be auto-deleted)
      await tx.delete(table.session).where(inArray(table.session.userId, userIds));
      await tx.delete(table.member).where(inArray(table.member.userId, userIds));
      await tx.delete(table.groupAssignment).where(inArray(table.groupAssignment.userId, userIds));
      await tx.delete(table.auditLog).where(inArray(table.auditLog.userId, userIds));

      // Meeting attendee rows keep their display name (user_id is set null): attendance lists are
      // kept as meeting records until a retention period for them is decided

      // Delete the users (this will cascade delete passkeys and secondary emails)
      await tx.delete(table.user).where(inArray(table.user.id, userIds));
    });

    console.log(`[GDPR Cleanup] Removed ${userIds.length} users inactive for ${retentionYears}+ years`);
  } catch (error) {
    console.error("[GDPR Cleanup] Error during inactive user cleanup:", error);
    throw error;
  }
}
