import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  analyzeRows,
  getColumnValidationErrors,
  getInvalidTypeIds,
  inferEndDate,
  parseImportCsv,
  validateCsvRows,
  type CsvRow,
} from "#lib/shared/member-import.js";

const header = "firstNames,lastName,homeMunicipality,email,membershipTypeId,membershipStartDate";

function row(overrides: Partial<CsvRow> = {}): CsvRow {
  return {
    firstNames: "Test",
    lastName: "User",
    homeMunicipality: "Helsinki",
    email: "test@example.com",
    membershipTypeId: "varsinainen-jasen",
    membershipStartDate: "2025-08-01",
    ...overrides,
  };
}

describe.for(["UTC", "Europe/Helsinki", "America/New_York"])("inferEndDate in %s", (timeZone) => {
  // The import page runs in the admin's browser time zone
  const originalTimeZone = process.env.TZ;
  beforeAll(() => {
    process.env.TZ = timeZone;
  });
  afterAll(() => {
    process.env.TZ = originalTimeZone;
  });

  it.for([
    { start: "2015-08-01", end: "2016-07-31", case: "Aug 1 ends Jul 31 next year" },
    { start: "2025-01-01", end: "2025-12-31", case: "Jan 1 ends Dec 31 the same year" },
    { start: "2027-03-01", end: "2028-02-29", case: "Mar 1 ends on the leap day" },
    { start: "2025-01-15", end: "2026-01-14", case: "mid-month ends a day short of a year" },
  ])("$case", ({ start, end }) => {
    expect(inferEndDate(start)).toBe(end);
  });
});

describe("getColumnValidationErrors", () => {
  it("accepts the required columns with or without the optional one", () => {
    expect(getColumnValidationErrors(header.split(","))).toEqual([]);
    expect(getColumnValidationErrors([...header.split(","), "isAllowedEmails"])).toEqual([]);
  });

  it("reports missing and unknown columns", () => {
    expect(getColumnValidationErrors(["email", "wrong"])).toEqual([
      {
        kind: "missing",
        columns: ["firstNames", "lastName", "homeMunicipality", "membershipTypeId", "membershipStartDate"],
      },
      { kind: "unknown", columns: ["wrong"] },
    ]);
  });
});

describe("validateCsvRows", () => {
  it("normalises emails", () => {
    const { rows, errors } = validateCsvRows([{ ...row(), email: " Test@Example.COM " }]);
    expect(errors).toEqual([]);
    expect(rows[0]?.email).toBe("test@example.com");
  });

  it.for([
    { field: "email", value: "not-an-email" },
    { field: "firstNames", value: "" },
    { field: "lastName", value: "  " },
    { field: "membershipTypeId", value: "" },
  ])("rejects a row with $field '$value'", ({ field, value }) => {
    const { rows, errors } = validateCsvRows([row(), { ...row(), [field]: value }]);
    expect(rows).toHaveLength(1);
    expect(errors).toEqual([{ row: 2, message: expect.stringContaining(field) }]);
  });
});

describe("parseImportCsv", () => {
  it("reads columns by header name in any order", () => {
    const csv = `email,membershipTypeId,membershipStartDate,firstNames,lastName,homeMunicipality
reorder@example.com,varsinainen-jasen,2025-08-01,Reorder,Test,Vantaa`;
    expect(parseImportCsv(csv)).toEqual({
      columnErrors: [],
      rowErrors: [],
      rows: [
        row({ email: "reorder@example.com", firstNames: "Reorder", lastName: "Test", homeMunicipality: "Vantaa" }),
      ],
    });
  });

  it("stops at column errors before checking rows", () => {
    const result = parseImportCsv("wrong,columns,here\nvalue1,value2,value3");
    expect(result.columnErrors.map((e) => e.kind)).toEqual(["missing", "unknown"]);
    expect(result.rows).toEqual([]);
    expect(result.rowErrors).toEqual([]);
  });

  it("ignores surrounding whitespace and keeps the optional column", () => {
    const csv = `\n${header},isAllowedEmails\nTest,User,Helsinki,test@example.com,varsinainen-jasen,2025-08-01,yes\n\n`;
    expect(parseImportCsv(csv).rows).toEqual([row({ isAllowedEmails: "yes" })]);
  });
});

describe("getInvalidTypeIds", () => {
  it("lists each unknown type once, in order", () => {
    const rows = [
      row({ membershipTypeId: "b" }),
      row({ membershipTypeId: "known" }),
      row({ membershipTypeId: "a" }),
      row({ membershipTypeId: "b" }),
    ];
    expect(getInvalidTypeIds(rows, ["known"])).toEqual(["b", "a"]);
  });
});

describe("analyzeRows", () => {
  const memberships = [{ id: "m-2025", membershipTypeId: "varsinainen-jasen", startTime: new Date("2025-08-01") }];

  it("matches rows by type and start date and groups the rest by missing membership", () => {
    const rows = [
      row(),
      row({ membershipStartDate: "2019-08-01" }),
      row({ email: "other@example.com", membershipStartDate: "2019-08-01" }),
      row({ membershipTypeId: "ulkojasen" }),
      row({ membershipTypeId: "nonexistent-type", membershipStartDate: "2021-08-01" }),
    ];
    const { matched, unmatched, unmatchedMemberships } = analyzeRows(rows, memberships);

    expect(matched).toEqual([{ ...row(), rowIndex: 0, matchedMembershipId: "m-2025" }]);
    expect(unmatched.map((r) => r.rowIndex)).toEqual([1, 2, 3, 4]);
    // Newest start first
    expect(unmatchedMemberships).toEqual([
      {
        key: "ulkojasen|2025-08-01",
        membershipTypeId: "ulkojasen",
        startDate: "2025-08-01",
        inferredEndDate: "2026-07-31",
        rowCount: 1,
        status: "pending",
      },
      {
        key: "nonexistent-type|2021-08-01",
        membershipTypeId: "nonexistent-type",
        startDate: "2021-08-01",
        inferredEndDate: "2022-07-31",
        rowCount: 1,
        status: "pending",
      },
      {
        key: "varsinainen-jasen|2019-08-01",
        membershipTypeId: "varsinainen-jasen",
        startDate: "2019-08-01",
        inferredEndDate: "2020-07-31",
        rowCount: 2,
        status: "pending",
      },
    ]);
  });
});
