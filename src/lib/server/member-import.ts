import { and, eq, inArray } from "drizzle-orm";
import type { PostgresJsDatabase, PostgresJsTransaction } from "drizzle-orm/postgres-js";
import type { Schema } from "#lib/server/db/index.js";
import * as table from "#lib/server/db/schema.js";
import { generateUserId } from "#lib/server/auth/utils.js";
import { getUsersByEmails } from "#lib/server/auth/secondary-email.js";
import { normalizeEmail } from "#lib/utils.js";
import type { CsvRow } from "#lib/shared/member-import.js";

type Executor = PostgresJsDatabase<Schema> | PostgresJsTransaction<Schema>;

export const IMPORT_BATCH_SIZE = 500;

export type ImportError = { row: number; email: string; error: string };

type ImportMembership = {
  id: string;
  membershipTypeId: string;
  startTime: Date;
  endTime: Date;
};

type ProcessedImportRow = {
  index: number;
  row: CsvRow;
  userId: string;
  membershipId: string;
  membership: ImportMembership;
  status: "active" | "resigned";
  isNewUser: boolean;
};

type RowReference = {
  row: CsvRow;
  originalIndex: number;
};

type MembershipLookup = {
  validTypeIds: Set<string>;
  membershipsByTypeId: Map<string, ImportMembership[]>;
};

function groupMembershipsByTypeId(memberships: ImportMembership[]): Map<string, ImportMembership[]> {
  const membershipsByTypeId = new Map<string, ImportMembership[]>();

  for (const membership of memberships) {
    const membershipsForType = membershipsByTypeId.get(membership.membershipTypeId) ?? [];
    membershipsForType.push(membership);
    membershipsByTypeId.set(membership.membershipTypeId, membershipsForType);
  }

  return membershipsByTypeId;
}

async function loadMembershipLookup(db: Executor): Promise<MembershipLookup> {
  const membershipTypes = await db.select().from(table.membershipType);
  const memberships = await db
    .select({
      id: table.membership.id,
      membershipTypeId: table.membership.membershipTypeId,
      startTime: table.membership.startTime,
      endTime: table.membership.endTime,
    })
    .from(table.membership);

  return {
    validTypeIds: new Set(membershipTypes.map((membershipType) => membershipType.id)),
    membershipsByTypeId: groupMembershipsByTypeId(memberships),
  };
}

async function loadUserIdsByEmail(db: Executor, rows: CsvRow[]): Promise<Map<string, string>> {
  const uniqueEmails = [...new Set(rows.map((row) => row.email))];
  const existingUsersByEmail = await getUsersByEmails(db, uniqueEmails);

  return new Map(Array.from(existingUsersByEmail, ([email, user]) => [email, user.id]));
}

function normalizeImportEmails(rows: CsvRow[]): CsvRow[] {
  return rows.map((row) => ({ ...row, email: normalizeEmail(row.email) }));
}

function sortRowsByLatestMembershipStart(rows: CsvRow[]): RowReference[] {
  return rows
    .map((row, originalIndex) => ({ row, originalIndex }))
    .toSorted((a, b) => new Date(b.row.membershipStartDate).getTime() - new Date(a.row.membershipStartDate).getTime());
}

function buildImportError(row: CsvRow, originalIndex: number, message: string): ImportError {
  return {
    row: originalIndex + 1,
    email: row.email,
    error: message,
  };
}

function findImportMembership(
  { row, originalIndex }: RowReference,
  { validTypeIds, membershipsByTypeId }: MembershipLookup,
): ImportMembership | ImportError {
  const membershipStartDate = new Date(row.membershipStartDate);

  if (Number.isNaN(membershipStartDate.getTime())) {
    return buildImportError(row, originalIndex, `Invalid membership start date "${row.membershipStartDate}"`);
  }

  if (!validTypeIds.has(row.membershipTypeId)) {
    return buildImportError(row, originalIndex, `Membership type ID "${row.membershipTypeId}" not found`);
  }

  const membershipOptions = membershipsByTypeId.get(row.membershipTypeId);
  if (!membershipOptions?.length) {
    return buildImportError(row, originalIndex, `No memberships found for type "${row.membershipTypeId}"`);
  }

  const matchingMembership = membershipOptions.find(
    (membership) => membership.startTime.getTime() === membershipStartDate.getTime(),
  );

  return (
    matchingMembership ??
    buildImportError(
      row,
      originalIndex,
      `No membership found for type "${row.membershipTypeId}" starting on ${row.membershipStartDate}`,
    )
  );
}

function prepareImportRow(
  rowReference: RowReference,
  membershipLookup: MembershipLookup,
  userIdsByEmail: Map<string, string>,
  now: Date,
): ProcessedImportRow | ImportError {
  const membership = findImportMembership(rowReference, membershipLookup);
  if ("error" in membership) {
    return membership;
  }

  const existingUserId = userIdsByEmail.get(rowReference.row.email);
  const userId = existingUserId ?? generateUserId();
  const isNewUser = !existingUserId;

  if (isNewUser) {
    userIdsByEmail.set(rowReference.row.email, userId);
  }

  return {
    index: rowReference.originalIndex,
    row: rowReference.row,
    userId,
    membershipId: membership.id,
    membership,
    status: membership.endTime < now ? "resigned" : "active",
    isNewUser,
  };
}

function membershipPeriod(membership: ImportMembership): string {
  return `${membership.startTime.toISOString().slice(0, 10)}–${membership.endTime.toISOString().slice(0, 10)}`;
}

function membershipsConflict(left: ImportMembership, right: ImportMembership): boolean {
  return (
    left.membershipTypeId !== right.membershipTypeId && left.startTime < right.endTime && right.startTime < left.endTime
  );
}

async function loadExistingApprovedMemberships(
  db: Executor,
  processedRows: ProcessedImportRow[],
): Promise<Map<string, ImportMembership[]>> {
  const userIds = [...new Set(processedRows.map((row) => row.userId))];
  const membershipsByUserId = new Map<string, ImportMembership[]>();

  for (let i = 0; i < userIds.length; i += IMPORT_BATCH_SIZE) {
    const userIdBatch = userIds.slice(i, i + IMPORT_BATCH_SIZE);
    if (userIdBatch.length === 0) continue;

    const existingRows = await db
      .select({
        userId: table.member.userId,
        id: table.membership.id,
        membershipTypeId: table.membership.membershipTypeId,
        startTime: table.membership.startTime,
        endTime: table.membership.endTime,
      })
      .from(table.member)
      .innerJoin(table.membership, eq(table.member.membershipId, table.membership.id))
      .where(and(inArray(table.member.userId, userIdBatch), inArray(table.member.status, ["active", "resigned"])));

    for (const existingRow of existingRows) {
      if (!existingRow.userId) continue;
      const memberships = membershipsByUserId.get(existingRow.userId) ?? [];
      memberships.push(existingRow);
      membershipsByUserId.set(existingRow.userId, memberships);
    }
  }

  return membershipsByUserId;
}

async function rejectAmbiguousMembershipTypes(
  db: Executor,
  processedRows: ProcessedImportRow[],
): Promise<{ importableRows: ProcessedImportRow[]; errors: ImportError[] }> {
  const rowsByUserId = Map.groupBy(processedRows, (row) => row.userId);
  const existingByUserId = await loadExistingApprovedMemberships(db, processedRows);
  const conflictsByUserId = new Map<string, Set<string>>();

  for (const [userId, userRows] of rowsByUserId) {
    const conflicts = new Set<string>();

    for (let leftIndex = 0; leftIndex < userRows.length; leftIndex++) {
      const left = userRows[leftIndex];
      if (!left) continue;

      for (let rightIndex = leftIndex + 1; rightIndex < userRows.length; rightIndex++) {
        const right = userRows[rightIndex];
        if (!right || !membershipsConflict(left.membership, right.membership)) continue;
        conflicts.add(
          `${left.membership.membershipTypeId} ${membershipPeriod(left.membership)} overlaps ` +
            `${right.membership.membershipTypeId} ${membershipPeriod(right.membership)} in the import`,
        );
      }

      for (const existing of existingByUserId.get(userId) ?? []) {
        if (!membershipsConflict(left.membership, existing)) continue;
        conflicts.add(
          `${left.membership.membershipTypeId} ${membershipPeriod(left.membership)} overlaps existing ` +
            `${existing.membershipTypeId} ${membershipPeriod(existing)}`,
        );
      }
    }

    if (conflicts.size > 0) conflictsByUserId.set(userId, conflicts);
  }

  const errors: ImportError[] = [];
  const importableRows = processedRows.filter((row) => {
    const conflicts = conflictsByUserId.get(row.userId);
    if (!conflicts) return true;
    errors.push(
      buildImportError(
        row.row,
        row.index,
        `Conflicting approved membership types: ${[...conflicts].join("; ")}. Resolve the membership type before importing.`,
      ),
    );
    return false;
  });

  return { importableRows, errors };
}

function prepareImportRows(
  rows: CsvRow[],
  membershipLookup: MembershipLookup,
  userIdsByEmail: Map<string, string>,
  now: Date,
): { processedRows: ProcessedImportRow[]; errors: ImportError[] } {
  const processedRows: ProcessedImportRow[] = [];
  const errors: ImportError[] = [];

  for (const rowReference of sortRowsByLatestMembershipStart(rows)) {
    const result = prepareImportRow(rowReference, membershipLookup, userIdsByEmail, now);
    if ("error" in result) {
      errors.push(result);
    } else {
      processedRows.push(result);
    }
  }

  return { processedRows, errors };
}

function uniqueProcessedRowsByEmail(rows: ProcessedImportRow[]): ProcessedImportRow[] {
  const rowsByEmail = new Map<string, ProcessedImportRow>();

  for (const row of rows) {
    if (!rowsByEmail.has(row.row.email)) {
      rowsByEmail.set(row.row.email, row);
    }
  }

  return Array.from(rowsByEmail.values());
}

function isAllowedEmailValue(value: string | undefined): boolean {
  return ["true", "yes"].includes(value?.toLowerCase().trim() ?? "");
}

async function insertNewUsers(db: Executor, processedRows: ProcessedImportRow[]): Promise<ProcessedImportRow[]> {
  const uniqueNewUsers = uniqueProcessedRowsByEmail(processedRows.filter((row) => row.isNewUser));

  for (let i = 0; i < uniqueNewUsers.length; i += IMPORT_BATCH_SIZE) {
    const batch = uniqueNewUsers.slice(i, i + IMPORT_BATCH_SIZE);
    const userValues = batch.map((processedRow) => ({
      id: processedRow.userId,
      email: processedRow.row.email,
      firstNames: processedRow.row.firstNames,
      lastName: processedRow.row.lastName,
      homeMunicipality: processedRow.row.homeMunicipality,
      adminRole: "none" as const,
      isAllowedEmails: isAllowedEmailValue(processedRow.row.isAllowedEmails),
    }));

    if (userValues.length > 0) {
      await db.insert(table.user).values(userValues);
    }
  }

  return uniqueNewUsers;
}

async function updateExistingUsers(
  db: Executor,
  processedRows: ProcessedImportRow[],
  errors: ImportError[],
): Promise<void> {
  const uniqueExistingUsers = uniqueProcessedRowsByEmail(processedRows.filter((row) => !row.isNewUser));

  for (const processedRow of uniqueExistingUsers) {
    try {
      await db
        .update(table.user)
        .set({
          firstNames: processedRow.row.firstNames,
          lastName: processedRow.row.lastName,
          homeMunicipality: processedRow.row.homeMunicipality,
        })
        .where(eq(table.user.id, processedRow.userId));
    } catch (err) {
      errors.push(
        buildImportError(
          processedRow.row,
          processedRow.index,
          err instanceof Error ? err.message : "Failed to update user",
        ),
      );
    }
  }
}

async function loadExistingMemberKeys(db: Executor, processedRows: ProcessedImportRow[]): Promise<Set<string>> {
  const userIds = [...new Set(processedRows.map((processedRow) => processedRow.userId))];
  const existingMemberKeys = new Set<string>();

  for (let i = 0; i < userIds.length; i += IMPORT_BATCH_SIZE) {
    const userIdBatch = userIds.slice(i, i + IMPORT_BATCH_SIZE);
    if (userIdBatch.length === 0) continue;

    const existingMembers = await db
      .select({
        userId: table.member.userId,
        membershipId: table.member.membershipId,
      })
      .from(table.member)
      .where(inArray(table.member.userId, userIdBatch));

    for (const member of existingMembers) {
      existingMemberKeys.add(`${member.userId}:${member.membershipId}`);
    }
  }

  return existingMemberKeys;
}

function getNewMemberRows(processedRows: ProcessedImportRow[], existingMemberKeys: Set<string>): ProcessedImportRow[] {
  const rowsByMemberKey = new Map<string, ProcessedImportRow>();

  for (const processedRow of processedRows) {
    const memberKey = `${processedRow.userId}:${processedRow.membershipId}`;
    if (!existingMemberKeys.has(memberKey) && !rowsByMemberKey.has(memberKey)) {
      rowsByMemberKey.set(memberKey, processedRow);
    }
  }

  return Array.from(rowsByMemberKey.values());
}

async function insertMemberBatch(db: Executor, memberRows: ProcessedImportRow[], errors: ImportError[]): Promise<void> {
  const rowByMemberKey = new Map<string, ProcessedImportRow>();
  const memberValues = memberRows.map((processedRow) => {
    const memberKey = `${processedRow.userId}:${processedRow.membershipId}`;
    rowByMemberKey.set(memberKey, processedRow);

    return {
      id: crypto.randomUUID(),
      userId: processedRow.userId,
      membershipId: processedRow.membershipId,
      status: processedRow.status,
    };
  });

  try {
    await db.insert(table.member).values(memberValues);
  } catch {
    await insertMemberBatchIndividually(db, memberValues, rowByMemberKey, errors);
  }
}

async function insertMemberBatchIndividually(
  db: Executor,
  memberValues: Array<{ id: string; userId: string; membershipId: string; status: "active" | "resigned" }>,
  rowByMemberKey: Map<string, ProcessedImportRow>,
  errors: ImportError[],
): Promise<void> {
  for (const memberValue of memberValues) {
    const memberKey = `${memberValue.userId}:${memberValue.membershipId}`;
    const processedRow = rowByMemberKey.get(memberKey);

    try {
      await db.insert(table.member).values(memberValue);
    } catch (innerErr) {
      if (!processedRow) continue;

      errors.push(
        buildImportError(
          processedRow.row,
          processedRow.index,
          innerErr instanceof Error ? innerErr.message : "Failed to create member record",
        ),
      );
    }
  }
}

async function insertNewMembers(db: Executor, memberRows: ProcessedImportRow[], errors: ImportError[]): Promise<void> {
  for (let i = 0; i < memberRows.length; i += IMPORT_BATCH_SIZE) {
    const batch = memberRows.slice(i, i + IMPORT_BATCH_SIZE);
    if (batch.length > 0) {
      await insertMemberBatch(db, batch, errors);
    }
  }
}

export type ImportResult = {
  successCount: number;
  totalRows: number;
  errors: ImportError[];
  newUsersCreated: number;
  membersCreated: number;
};

/**
 * Imports validated CSV rows: matches each row to an existing membership by type and start date,
 * finds users by primary or verified secondary email (creating the rest), updates matched users'
 * names and home municipality, rejects people whose membership types would overlap, and adds the
 * member rows that don't exist yet. Rows that fail come back as errors; the others are imported.
 */
export async function importMemberRows(
  db: Executor,
  parsedRows: CsvRow[],
  { now = new Date() }: { now?: Date } = {},
): Promise<ImportResult> {
  const membershipLookup = await loadMembershipLookup(db);
  const userIdsByEmail = await loadUserIdsByEmail(db, parsedRows);
  const rows = normalizeImportEmails(parsedRows);
  const { processedRows, errors } = prepareImportRows(rows, membershipLookup, userIdsByEmail, now);
  const ambiguityResult = await rejectAmbiguousMembershipTypes(db, processedRows);
  errors.push(...ambiguityResult.errors);
  const importableRows = ambiguityResult.importableRows;

  const uniqueNewUsers = await insertNewUsers(db, importableRows);
  await updateExistingUsers(db, importableRows, errors);

  const existingMemberKeys = await loadExistingMemberKeys(db, importableRows);
  const membersToInsert = getNewMemberRows(importableRows, existingMemberKeys);
  await insertNewMembers(db, membersToInsert, errors);

  const errorRowIndices = new Set(errors.map((e) => e.row - 1));

  return {
    successCount: rows.length - errorRowIndices.size,
    totalRows: rows.length,
    errors,
    newUsersCreated: uniqueNewUsers.length,
    membersCreated: membersToInsert.length,
  };
}

export type LegacyMembershipInput = { membershipTypeId: string; startTime: string; endTime: string };

/** Creates memberships without a Stripe price, skipping any whose type and start time already exist */
export async function createLegacyMemberships(db: Executor, memberships: LegacyMembershipInput[]) {
  if (memberships.length === 0) return [];

  return db
    .insert(table.membership)
    .values(
      memberships.map((m) => ({
        id: crypto.randomUUID(),
        membershipTypeId: m.membershipTypeId,
        stripePriceId: null,
        startTime: new Date(m.startTime),
        endTime: new Date(m.endTime),
        requiresStudentVerification: false,
      })),
    )
    .onConflictDoNothing({ target: [table.membership.membershipTypeId, table.membership.startTime] })
    .returning();
}
