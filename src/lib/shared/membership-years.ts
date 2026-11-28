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

/**
 * Academic years a membership covers. A couple of weeks of slack at each end keeps
 * periods like 1.8.–31.7. (or ones that end a day into the next year) to a single year.
 */
export function academicYearsCovered(startTime: Date, endTime: Date): number[] {
  const first = academicYearOf(new Date(startTime.getTime() + 14 * DAY_MS));
  const last = Math.max(first, academicYearOf(new Date(endTime.getTime() - 14 * DAY_MS)));
  return Array.from({ length: last - first + 1 }, (_, i) => first + i);
}

/** "2024–25" */
export function formatAcademicYear(year: number): string {
  return `${year}–${String((year + 1) % 100).padStart(2, "0")}`;
}
