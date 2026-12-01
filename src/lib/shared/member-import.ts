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
