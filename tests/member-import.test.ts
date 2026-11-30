import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { inferEndDate } from "#lib/shared/member-import.js";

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
