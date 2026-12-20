import type { RequestEvent } from "@sveltejs/kit";
import { db } from "#lib/server/db/index.js";
import type { LocalizedString } from "#lib/server/db/schema.js";
import { auditFromEvent } from "#lib/server/audit.js";
import { sendMemberEmail } from "#lib/server/emails/index.js";
import { getLL } from "#lib/server/i18n.js";
import { getMembershipName } from "#lib/server/utils/membership.js";
import { getUserLocale } from "#lib/server/utils/user.js";
import { formatFullName, getDisplayFirstName } from "#lib/utils.js";

type FailureReason = "no_email" | "send_failed";

// Keep total delivery well under Azure App Service's ~230s request timeout.
const NOTICE_BUDGET_MS = 150_000;

/** The decision audit always stores a concrete reason; emails localize the default when none is given. */
export function deemResignedAuditReason(reason?: string): string {
  return reason?.trim() || getLL("fi").admin.members.table.deemResignedDefaultReason();
}

/**
 * Email the §8 notice to members who were just deemed resigned, one email per person, and record
 * the outcome in a follow-up audit entry. Call only after the status change has committed:
 * a failed send is reported back, never thrown.
 */
export async function sendDeemedResignedNotices(
  event: RequestEvent,
  { memberIds, reason, decisionAuditId }: { memberIds: string[]; reason?: string; decisionAuditId: string },
) {
  const decisionDate = new Date();
  const signal = AbortSignal.timeout(NOTICE_BUDGET_MS);

  const rows = await db.query.member.findMany({
    where: { id: { in: memberIds } },
    with: { user: true, membership: { with: { membershipType: true } } },
  });
  rows.sort((a, b) => memberIds.indexOf(a.id) - memberIds.indexOf(b.id));

  let sentCount = 0;
  const sentMemberIds: string[] = [];
  const failed: Array<{
    memberId: string;
    memberName: string;
    email: string | null;
    reason: FailureReason;
    memberships: Array<{ name: LocalizedString; startDate: Date; endDate: Date }>;
  }> = [];
  const failures: Array<{ memberId: string; email: string | null; reason: FailureReason; error?: string }> = [];

  // A person with several memberships gets one notice; organization rows have no user
  for (const group of Map.groupBy(rows, (row) => row.userId ?? row.id).values()) {
    const [first] = group;
    if (!first) continue;
    const { user } = first;
    const ids = group.map((row) => row.id);
    const email = user?.email.trim() || null;

    let failure: FailureReason;
    let error: string | undefined;
    if (!user || !email) {
      failure = "no_email";
    } else if (signal.aborted) {
      failure = "send_failed";
      error = "Notice delivery time budget exceeded";
    } else {
      const locale = getUserLocale(user);
      try {
        await sendMemberEmail({
          recipientEmail: email,
          emailType: "member_deemed_resigned",
          metadata: {
            firstName: getDisplayFirstName(user),
            memberships: group.map((row) => ({
              name: getMembershipName(row.membership, locale),
              startDate: row.membership.startTime,
              endDate: row.membership.endTime,
            })),
            decisionDate,
            reason,
          },
          locale,
          signal,
        });
        sentCount++;
        sentMemberIds.push(...ids);
        continue;
      } catch (err) {
        console.error(`[deem-resigned] Failed to send notice for member(s) ${ids.join(",")}:`, err);
        failure = "send_failed";
        error = err instanceof Error ? err.message : String(err);
      }
    }

    failed.push({
      memberId: first.id,
      memberName: user ? formatFullName(user) : (first.organizationName ?? first.id),
      email,
      reason: failure,
      memberships: group.map((row) => ({
        name: row.membership.membershipType.name,
        startDate: row.membership.startTime,
        endDate: row.membership.endTime,
      })),
    });
    failures.push(...ids.map((memberId) => ({ memberId, email, reason: failure, ...(error ? { error } : {}) })));
  }

  await auditFromEvent(event, "member.deem_resigned_notice", {
    targetType: "member",
    targetId: memberIds.join(","),
    metadata: {
      decisionAuditId,
      decisionDate: decisionDate.toISOString(),
      sentMemberIds,
      failedMemberIds: failures.map((f) => f.memberId),
      sentCount,
      failedCount: failed.length,
      failures,
    },
  });

  return { sentCount, failed };
}
