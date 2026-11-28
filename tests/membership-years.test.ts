import { describe, expect, it } from "vitest";
import {
  academicYearOf,
  academicYearsCovered,
  findBlockingMergeConflicts,
  formatAcademicYear,
} from "#lib/shared/membership-years.js";
import type { MemberStatus } from "#lib/shared/enums.js";

type Entry = { membershipId: string; status: MemberStatus };

describe("academic years", () => {
  it("starts the year on 1 August in Finnish time", () => {
    // Midnight 1.8. in Helsinki is still 31.7. in UTC
    expect(academicYearOf(new Date("2024-07-31T21:00:00Z"))).toBe(2024);
    expect(academicYearOf(new Date("2024-07-31T20:59:59Z"))).toBe(2023);
    expect(academicYearOf(new Date("2025-03-15T12:00:00Z"))).toBe(2024);
  });

  it("counts a 1.8.–31.7. membership as one year", () => {
    expect(academicYearsCovered(new Date("2024-08-01"), new Date("2025-07-31"))).toEqual([2024]);
    expect(academicYearsCovered(new Date("2024-08-01"), new Date("2025-08-01"))).toEqual([2024]);
  });

  it("keeps a short membership in the year it falls in", () => {
    expect(academicYearsCovered(new Date("2025-07-20"), new Date("2025-07-25"))).toEqual([2024]);
    expect(academicYearsCovered(new Date("2025-08-02"), new Date("2025-08-05"))).toEqual([2025]);
  });

  it("ignores a short spill into the next year", () => {
    expect(academicYearsCovered(new Date("2024-08-01"), new Date("2025-08-10"))).toEqual([2024]);
  });

  it("spans every year a longer membership covers", () => {
    expect(academicYearsCovered(new Date("2022-08-01"), new Date("2025-07-31"))).toEqual([2022, 2023, 2024]);
  });

  it("formats the year as a range", () => {
    expect(formatAcademicYear(2024)).toBe("2024–25");
    expect(formatAcademicYear(2099)).toBe("2099–00");
  });
});

describe("findBlockingMergeConflicts", () => {
  it("only flags the same membership held in blocking statuses on both accounts", () => {
    const a: Entry[] = [
      { membershipId: "m1", status: "active" },
      { membershipId: "m2", status: "resigned" },
      { membershipId: "m3", status: "awaiting_payment" },
    ];
    const b: Entry[] = [
      { membershipId: "m1", status: "awaiting_approval" },
      { membershipId: "m2", status: "active" },
      { membershipId: "m4", status: "active" },
    ];
    expect(findBlockingMergeConflicts(a, b)).toEqual([{ primary: a[0], secondary: b[0] }]);
  });
});
