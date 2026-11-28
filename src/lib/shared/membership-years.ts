import { BLOCKING_MEMBER_STATUSES, type MemberStatus } from "./enums.js";

/** One member row as the year strip needs it. */
export type MembershipHistoryEntry = {
  memberId: string;
  membershipId: string;
  membershipTypeId: string;
  membershipTypeName: { fi: string; en: string };
  status: MemberStatus;
  startTime: Date;
  endTime: Date;
};

type ConflictCandidate = Pick<MembershipHistoryEntry, "membershipId" | "status">;

/**
 * Pairs that block merging two accounts: both hold the same membership in a blocking status.
 * The merge command and the year strip both use this, so the strip shows exactly what the merge rejects.
 */
export function findBlockingMergeConflicts<T extends ConflictCandidate>(primary: T[], secondary: T[]) {
  const conflicts: { primary: T; secondary: T }[] = [];
  for (const s of secondary) {
    if (!BLOCKING_MEMBER_STATUSES.has(s.status)) continue;
    for (const p of primary) {
      if (p.membershipId === s.membershipId && BLOCKING_MEMBER_STATUSES.has(p.status)) {
        conflicts.push({ primary: p, secondary: s });
      }
    }
  }
  return conflicts;
}

const helsinkiMonthYear = new Intl.DateTimeFormat("en-US", {
  timeZone: "Europe/Helsinki",
  year: "numeric",
  month: "numeric",
});

/** The calendar year an academic year (August to July) starts in, using Finnish time. */
export function academicYearOf(date: Date): number {
  const parts = helsinkiMonthYear.formatToParts(date);
  const year = Number(parts.find((p) => p.type === "year")?.value);
  const month = Number(parts.find((p) => p.type === "month")?.value);
  return month >= 8 ? year : year - 1;
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** 1 August, midnight in Finnish summer time (UTC+3). */
function academicYearStart(year: number): number {
  return Date.UTC(year, 7, 1) - 3 * 60 * 60 * 1000;
}

/**
 * Academic years a membership covers: those it overlaps by at least half its length
 * or by 60 days. A 1.8.–31.7. period, or one that spills a day or a week into the next
 * year, stays a single year, and a short period stays in the year it falls in.
 */
export function academicYearsCovered(startTime: Date, endTime: Date): number[] {
  const start = startTime.getTime();
  const end = Math.max(endTime.getTime(), start);
  const needed = Math.min((end - start) / 2, 60 * DAY_MS);
  const years: number[] = [];
  for (let year = academicYearOf(startTime); year <= academicYearOf(new Date(end)); year++) {
    const overlap = Math.min(end, academicYearStart(year + 1)) - Math.max(start, academicYearStart(year));
    if (overlap >= needed) years.push(year);
  }
  return years;
}

/** "2024–25" */
export function formatAcademicYear(year: number): string {
  return `${year}–${String((year + 1) % 100).padStart(2, "0")}`;
}
