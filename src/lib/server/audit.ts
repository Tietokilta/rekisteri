import { db } from "#lib/server/db/index.js";
import * as table from "#lib/server/db/schema.js";
import type { RequestEvent } from "@sveltejs/kit";
import { encodeBase32LowerCase } from "@oslojs/encoding";

type AuditAction =
  | "auth.login"
  | "auth.login_failed"
  | "auth.logout"
  | "auth.passkey_registered"
  | "auth.passkey_deleted"
  | "auth.account_switch"
  | "auth.sign_out_other_devices"
  | "member.approve"
  | "member.auto_approve"
  | "member.payment_received"
  | "member.checkout_failed"
  | "member.reject"
  | "member.deem_resigned"
  | "member.resign"
  | "member.reactivate"
  | "member.type_change"
  | "member.create"
  | "member.bulk_approve"
  | "member.bulk_reject"
  | "member.bulk_deem_resigned"
  | "member.bulk_resign"
  | "member.bulk_reactivate"
  | "member.bulk_import"
  | "member.export"
  | "membership.create"
  | "membership.update"
  | "membership.delete"
  | "membership_type.create"
  | "membership_type.update"
  | "membership_type.delete"
  | "app_customization.update"
  | "admin.verify_qr"
  | "group.create"
  | "group.update"
  | "group.archive"
  | "group.restore"
  | "group.sign_in"
  | "group_assignment.create"
  | "group_assignment.delete"
  | "group_inclusion.create"
  | "group_inclusion.delete"
  | "user.role_change"
  | "user.merge"
  | "user.change_primary_email"
  | "user.update_profile"
  | "oidc_client.create"
  | "oidc_client.update"
  | "oidc_client.delete"
  | "oidc_client.regenerate_secret"
  | "oidc_consent.create"
  | "oidc_consent.revoke"
  | "oidc_entity.create"
  | "oidc_entity.error";

interface AuditLogParams {
  userId?: string;
  action: AuditAction;
  targetType?: string;
  targetId?: string;
  metadata?: Record<string, unknown>;
  ipAddress?: string;
  userAgent?: string;
}

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/**
 * Create an audit log entry.
 *
 * Without `tx` this is best-effort: a failed insert is logged and swallowed.
 * With `tx` the entry is part of that transaction, and a failed insert rolls it back,
 * for records that must not go missing, such as board decisions.
 */
export async function createAuditLog(params: AuditLogParams, tx?: Tx): Promise<string> {
  const id = encodeBase32LowerCase(crypto.getRandomValues(new Uint8Array(16)));
  const values = {
    id,
    userId: params.userId || null,
    action: params.action,
    targetType: params.targetType || null,
    targetId: params.targetId || null,
    metadata: params.metadata || null,
    ipAddress: params.ipAddress || null,
    userAgent: params.userAgent || null,
  };

  if (tx) {
    await tx.insert(table.auditLog).values(values);
    return id;
  }

  try {
    await db.insert(table.auditLog).values(values);
    return id;
  } catch (error) {
    // Don't fail the operation if audit logging fails, but log the error
    console.error("[Audit] Failed to create audit log:", error);
    return id;
  }
}

/**
 * Helper to create audit log from a request event
 * Uses adapter-provided client IP (respects ADDRESS_HEADER environment variable)
 * Azure App Service provides X-Client-IP header (no port, cannot be spoofed)
 * See: https://github.com/Azure/app-service-linux-docs/blob/master/Things_You_Should_Know/headers.md
 */
export async function auditFromEvent(
  event: RequestEvent,
  action: AuditAction,
  options?: {
    targetType?: string;
    targetId?: string;
    metadata?: Record<string, unknown>;
  },
  tx?: Tx,
): Promise<string> {
  return await createAuditLog(
    {
      userId: event.locals.user?.id,
      action,
      targetType: options?.targetType,
      targetId: options?.targetId,
      metadata: options?.metadata,
      ipAddress: event.getClientAddress(),
      userAgent: event.request.headers.get("user-agent") || undefined,
    },
    tx,
  );
}

/**
 * Audit a successful login
 */
export async function auditLogin(event: RequestEvent, userId: string): Promise<void> {
  await auditFromEvent(event, "auth.login", {
    targetType: "user",
    targetId: userId,
  });
}

/**
 * Audit a failed login attempt
 */
export async function auditLoginFailed(event: RequestEvent, email: string): Promise<void> {
  await createAuditLog({
    action: "auth.login_failed",
    metadata: { email },
    ipAddress: event.getClientAddress(),
    userAgent: event.request.headers.get("user-agent") || undefined,
  });
}

/**
 * Audit a member status change
 */
export async function auditMemberAction(
  event: RequestEvent,
  action: Extract<
    AuditAction,
    | "member.approve"
    | "member.reject"
    | "member.deem_resigned"
    | "member.resign"
    | "member.reactivate"
    | "member.type_change"
  >,
  memberId: string,
  metadata?: Record<string, unknown>,
  tx?: Tx,
): Promise<void> {
  await auditFromEvent(event, action, { targetType: "member", targetId: memberId, metadata }, tx);
}

/**
 * Audit a bulk member status change
 */
export async function auditBulkMemberAction(
  event: RequestEvent,
  action: Extract<
    AuditAction,
    | "member.bulk_approve"
    | "member.bulk_reject"
    | "member.bulk_deem_resigned"
    | "member.bulk_resign"
    | "member.bulk_reactivate"
  >,
  memberIds: string[],
  metadata?: Record<string, unknown>,
  tx?: Tx,
): Promise<void> {
  await auditFromEvent(
    event,
    action,
    {
      targetType: "member",
      targetId: memberIds.join(","),
      metadata: {
        ...metadata,
        memberIds,
        count: memberIds.length,
      },
    },
    tx,
  );
}

/**
 * Audit a passkey registration
 */
export async function auditPasskeyRegistered(
  userId: string,
  passkeyId: string,
  ipAddress?: string,
  userAgent?: string,
  metadata?: Record<string, unknown>,
): Promise<void> {
  await createAuditLog({
    userId,
    action: "auth.passkey_registered",
    targetType: "passkey",
    targetId: passkeyId,
    metadata,
    ipAddress,
    userAgent,
  });
}

/**
 * Audit a passkey deletion
 */
export async function auditPasskeyDeleted(
  userId: string,
  passkeyId: string,
  ipAddress?: string,
  userAgent?: string,
): Promise<void> {
  await createAuditLog({
    userId,
    action: "auth.passkey_deleted",
    targetType: "passkey",
    targetId: passkeyId,
    ipAddress,
    userAgent,
  });
}

/**
 * Audit a user administrative action (promote, demote, merge)
 */
export async function auditUserAdminAction(
  event: RequestEvent,
  action: Extract<AuditAction, "user.role_change" | "user.merge">,
  targetUserId: string,
  metadata?: Record<string, unknown>,
): Promise<void> {
  await auditFromEvent(event, action, {
    targetType: "user",
    targetId: targetUserId,
    metadata,
  });
}

/**
 * Audit a primary email change
 */
export async function auditEmailChange(
  event: RequestEvent,
  userId: string,
  oldEmail: string,
  newEmail: string,
): Promise<void> {
  await auditFromEvent(event, "user.change_primary_email", {
    targetType: "user",
    targetId: userId,
    metadata: {
      oldEmail,
      newEmail,
    },
  });
}
