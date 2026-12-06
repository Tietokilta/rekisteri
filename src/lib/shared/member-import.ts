import Papa from "papaparse";
import * as v from "valibot";
import { nameSchema } from "#lib/shared/name.js";
import { normalizeEmail } from "#lib/utils.js";

export const csvRowSchema = v.object({
  firstNames: v.pipe(nameSchema, v.minLength(1)),
  lastName: v.pipe(nameSchema, v.minLength(1)),
  homeMunicipality: v.pipe(v.string(), v.minLength(1)),
  email: v.pipe(v.string(), v.email()),
  membershipTypeId: v.pipe(v.string(), v.minLength(1)),
  membershipStartDate: v.pipe(v.string(), v.minLength(1)),
  isAllowedEmails: v.optional(v.string()),
});

export type CsvRow = v.InferOutput<typeof csvRowSchema>;

export const requiredColumns = [
  "firstNames",
  "lastName",
  "homeMunicipality",
  "email",
  "membershipTypeId",
  "membershipStartDate",
] as const;

export const optionalColumns = ["isAllowedEmails"] as const;

const allKnownColumns = new Set<string>([...requiredColumns, ...optionalColumns]);

export type ColumnError = { kind: "missing" | "unknown"; columns: string[] };

export type RowError = { row: number; message: string };

export type MembershipActionStatus = "creating" | "created" | "error";

export type UnmatchedMembership = {
  key: string;
  membershipTypeId: string;
  startDate: string;
  inferredEndDate: string;
  rowCount: number;
  linkedMembershipId?: string;
  status: "pending" | MembershipActionStatus;
};

export type AnalyzedRow = CsvRow & {
  rowIndex: number;
  matchedMembershipId?: string;
};

type MembershipOption = { id: string; membershipTypeId: string; startTime: Date };

/** Infers a membership's end date from its start date (Aug 1 -> Jul 31 next year) */
export function inferEndDate(startDateStr: string): string {
  // A date-only string parses as UTC midnight, so read and build it in UTC: local-time getters
  // shift the result by a day in time zones off UTC (Helsinki, where admins run this)
  const startDate = new Date(startDateStr);
  // If start is Aug 1, end is Jul 31 next year
  // Otherwise, end is one year later minus one day
  const startMonth = startDate.getUTCMonth();
  const startDay = startDate.getUTCDate();

  if (startMonth === 7 && startDay === 1) {
    // August 1 -> July 31 next year
    return `${startDate.getUTCFullYear() + 1}-07-31`;
  }
  // Default: one year later minus one day
  const endYear = startDate.getUTCFullYear() + 1;
  const endMonth = startMonth;
  const endDay = startDay - 1;
  // When startDay is 1, endDay becomes 0. Date.UTC normalizes this
  // to the last day of the previous month (e.g., March 0 -> Feb 28/29).
  const endDate = new Date(Date.UTC(endYear, endMonth, endDay));
  return endDate.toISOString().split("T", 1)[0] ?? "";
}

export function getColumnValidationErrors(fields: string[]): ColumnError[] {
  const missingRequired = requiredColumns.filter((column) => !fields.includes(column));
  const unknownFields = fields.filter((field) => !allKnownColumns.has(field));
  const errors: ColumnError[] = [];

  if (missingRequired.length > 0) {
    errors.push({ kind: "missing", columns: missingRequired });
  }

  if (unknownFields.length > 0) {
    errors.push({ kind: "unknown", columns: unknownFields });
  }

  return errors;
}

function formatRowValidationIssues(issues: v.BaseIssue<unknown>[]): string {
  return issues
    .map((issue) => `${issue.path?.map((pathItem) => pathItem.key).join(".") || "field"}: ${issue.message}`)
    .join(", ");
}

export function validateCsvRows(csvRows: unknown[]): { rows: CsvRow[]; errors: RowError[] } {
  const rows: CsvRow[] = [];
  const errors: RowError[] = [];

  for (let i = 0; i < csvRows.length; i++) {
    const rowData = csvRows[i] as Record<string, unknown>;
    if (typeof rowData?.email === "string") {
      rowData.email = normalizeEmail(rowData.email);
    }

    const validation = v.safeParse(csvRowSchema, rowData);
    if (validation.success) {
      rows.push(validation.output);
    } else {
      errors.push({ row: i + 1, message: formatRowValidationIssues(validation.issues) });
    }
  }

  return { rows, errors };
}

/** Parses CSV text by header name, then checks the columns and every row */
export function parseImportCsv(csvText: string): {
  columnErrors: ColumnError[];
  rows: CsvRow[];
  rowErrors: RowError[];
} {
  const csv = Papa.parse(csvText.trim(), { header: true });
  const columnErrors = getColumnValidationErrors(csv.meta.fields ?? []);

  if (columnErrors.length > 0) {
    return { columnErrors, rows: [], rowErrors: [] };
  }

  const { rows, errors } = validateCsvRows(csv.data);
  return { columnErrors, rows, rowErrors: errors };
}

export function getInvalidTypeIds(rows: CsvRow[], typeIds: string[]): string[] {
  const invalidTypes: string[] = [];

  for (const row of rows) {
    if (!typeIds.includes(row.membershipTypeId) && !invalidTypes.includes(row.membershipTypeId)) {
      invalidTypes.push(row.membershipTypeId);
    }
  }

  return invalidTypes;
}

/** Splits rows into those with an existing membership and those without, grouping the missing memberships */
export function analyzeRows(rows: CsvRow[], memberships: MembershipOption[]) {
  const matched: AnalyzedRow[] = [];
  const unmatched: AnalyzedRow[] = [];
  const unmatchedKeys = new Map<string, UnmatchedMembership>();

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    if (!row) continue;

    const startDate = new Date(row.membershipStartDate);
    const membership = memberships.find(
      (m) => m.membershipTypeId === row.membershipTypeId && m.startTime.getTime() === startDate.getTime(),
    );

    if (membership) {
      matched.push({ ...row, rowIndex: i, matchedMembershipId: membership.id });
    } else {
      unmatched.push({ ...row, rowIndex: i });

      const key = `${row.membershipTypeId}|${row.membershipStartDate}`;
      const existing = unmatchedKeys.get(key);
      if (existing) {
        existing.rowCount++;
      } else {
        unmatchedKeys.set(key, {
          key,
          membershipTypeId: row.membershipTypeId,
          startDate: row.membershipStartDate,
          inferredEndDate: inferEndDate(row.membershipStartDate),
          rowCount: 1,
          status: "pending",
        });
      }
    }
  }

  return {
    matched,
    unmatched,
    unmatchedMemberships: Array.from(unmatchedKeys.values()).toSorted((a, b) => b.startDate.localeCompare(a.startDate)),
  };
}
