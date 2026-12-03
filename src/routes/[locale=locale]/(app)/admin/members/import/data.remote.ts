import { error } from "@sveltejs/kit";
import { form, command, getRequestEvent } from "$app/server";
import * as v from "valibot";
import { db } from "#lib/server/db/index.js";
import {
  csvRowSchema,
  importMembersSchema,
  createLegacyMembershipSchema,
  createLegacyMembershipsBatchSchema,
  type CsvRow,
} from "./schema";
import { getLL } from "#lib/server/i18n.js";
import { userHasAdminWriteAccess } from "#lib/server/auth/admin.js";
import { auditFromEvent } from "#lib/server/audit.js";
import { createLegacyMemberships as insertLegacyMemberships, importMemberRows } from "#lib/server/member-import.js";

function parseImportRows(rowsJson: string, invalidDataFormatMessage: string): CsvRow[] {
  let rows: unknown;
  try {
    rows = JSON.parse(rowsJson);
  } catch {
    error(400, invalidDataFormatMessage);
  }

  const validation = v.safeParse(v.array(csvRowSchema), rows);
  if (!validation.success) {
    const issues = validation.issues
      .slice(0, 5)
      .map((issue) => {
        const path = issue.path?.map((p) => p.key).join(".") || "unknown";
        return `Row ${path}: ${issue.message}`;
      })
      .join("; ");
    error(400, `Validation failed: ${issues}`);
  }

  return validation.output;
}

export const importMembers = form(importMembersSchema, async ({ rows: rowsJson }) => {
  const event = getRequestEvent();
  const LL = getLL(event.locals.locale);

  if (!event.locals.session || !userHasAdminWriteAccess(event.locals.user)) {
    error(404, LL.error.resourceNotFound());
  }

  const parsedRows = parseImportRows(rowsJson, LL.admin.import.invalidDataFormat());
  const result = await importMemberRows(db, parsedRows);

  await auditFromEvent(event, "member.bulk_import", {
    targetType: "member",
    metadata: {
      totalRows: result.totalRows,
      successCount: result.successCount,
      errorCount: result.errors.length,
      newUsersCreated: result.newUsersCreated,
      membersCreated: result.membersCreated,
    },
  });

  return {
    success: true,
    successCount: result.successCount,
    totalRows: result.totalRows,
    errors: result.errors,
  };
});

// Create a single legacy membership (no Stripe price)
export const createLegacyMembership = command(createLegacyMembershipSchema, async (data) => {
  const event = getRequestEvent();
  const LL = getLL(event.locals.locale);

  if (!event.locals.session || !userHasAdminWriteAccess(event.locals.user)) {
    error(404, LL.error.resourceNotFound());
  }

  const [membership] = await insertLegacyMemberships(db, [data]);

  if (membership) {
    await auditFromEvent(event, "membership.create", {
      targetType: "membership",
      targetId: membership.id,
      metadata: {
        membershipTypeId: data.membershipTypeId,
        startTime: data.startTime,
        endTime: data.endTime,
        legacy: true,
      },
    });
  }

  return { success: true, membership: membership ?? null };
});

// Batch create multiple legacy memberships
export const createLegacyMemberships = command(createLegacyMembershipsBatchSchema, async ({ memberships }) => {
  const event = getRequestEvent();
  const LL = getLL(event.locals.locale);

  if (!event.locals.session || !userHasAdminWriteAccess(event.locals.user)) {
    error(404, LL.error.resourceNotFound());
  }

  const created = await insertLegacyMemberships(db, memberships);

  if (created.length > 0) {
    await auditFromEvent(event, "membership.create", {
      targetType: "membership",
      metadata: { count: created.length, legacy: true, batch: true },
    });
  }

  return { success: true, count: created.length };
});
