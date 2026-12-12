import { error } from "@sveltejs/kit";
import { getRequestEvent, command, query } from "$app/server";
import { db } from "#lib/server/db/index.js";
import * as table from "#lib/server/db/schema.js";
import { eq, inArray, sql } from "drizzle-orm";
import { isNonEmpty, formatDate } from "#lib/utils.js";
import { updateUserRoleSchema, mergeUsersSchema, mergeMeetingConflictsSchema } from "./schema";
import { getMembershipHistory } from "#lib/server/membership/history.js";
import { appsUsedBy, mergeUsers as mergeUserAccounts, UserMergeBlockedError } from "#lib/server/user-merge.js";
import { auditUserAdminAction } from "#lib/server/audit.js";
import { getLL } from "#lib/server/i18n.js";
import { userHasAdminWriteAccess } from "#lib/server/auth/admin.js";

export const updateUserRole = command(updateUserRoleSchema, async ({ userId, role }) => {
  const event = getRequestEvent();
  const LL = getLL(event.locals.locale);
  const currentUser = event.locals.user;

  if (!event.locals.session || !currentUser || !userHasAdminWriteAccess(currentUser)) {
    error(404, LL.error.resourceNotFound());
  }

  const user = await db.query.user.findFirst({
    where: { id: userId },
  });

  if (!user) {
    error(404, LL.admin.users.userNotFound());
  }

  // Prevent changing your own role
  if (user.id === currentUser.id) {
    error(400, LL.admin.users.cannotChangeOwnRole());
  }

  const previousRole = user.adminRole;

  // No-op if role is unchanged
  if (previousRole === role) {
    return { success: true, message: "No change" };
  }

  await db.transaction(async (tx) => {
    // If demoting from admin, check we're not removing the last admin
    if (previousRole === "admin" && role !== "admin") {
      const adminCount = await tx
        .select({ count: sql<number>`count(*)` })
        .from(table.user)
        .where(eq(table.user.adminRole, "admin"));

      if (!isNonEmpty(adminCount) || adminCount[0].count <= 1) {
        error(400, LL.admin.users.cannotDemoteLastAdmin());
      }
    }

    await tx.update(table.user).set({ adminRole: role }).where(eq(table.user.id, userId));
  });

  // Log the action
  await auditUserAdminAction(event, "user.role_change", userId, {
    userEmail: user.email,
    previousRole,
    newRole: role,
  });

  return { success: true, message: "User role updated successfully" };
});

export const mergeUsers = command(
  mergeUsersSchema,
  async ({ primaryUserId, secondaryUserId, confirmPrimaryEmail, confirmSecondaryEmail }) => {
    const event = getRequestEvent();
    const LL = getLL(event.locals.locale);
    const adminUser = event.locals.user;

    if (!event.locals.session || !adminUser || !userHasAdminWriteAccess(adminUser)) {
      error(404, LL.error.resourceNotFound());
    }

    // Validate that users are not the same
    if (primaryUserId === secondaryUserId) {
      error(400, LL.admin.users.cannotMergeSelf());
    }

    // The merge checks both accounts exist and that the typed emails match, once it has locked them
    try {
      await mergeUserAccounts(db, {
        primaryUserId,
        secondaryUserId,
        confirmedEmails: { primary: confirmPrimaryEmail, secondary: confirmSecondaryEmail },
        actor: {
          userId: adminUser.id,
          ipAddress: event.getClientAddress(),
          userAgent: event.request.headers.get("user-agent") ?? undefined,
        },
      });
    } catch (err) {
      if (!(err instanceof UserMergeBlockedError)) throw err;
      const { block } = err;
      if (block.kind === "not-found") {
        error(
          404,
          block.account === "primary" ? LL.admin.users.primaryUserNotFound() : LL.admin.users.secondaryUserNotFound(),
        );
      }
      if (block.kind === "email-mismatch") {
        error(
          400,
          block.account === "primary" ? LL.admin.users.primaryEmailMismatch() : LL.admin.users.secondaryEmailMismatch(),
        );
      }
      if (block.kind === "last-admin") error(400, LL.admin.users.cannotDemoteLastAdmin());
      if (block.kind === "group-assignments") error(400, LL.admin.users.cannotMergeGroupAssignments());
      if (block.kind === "overlapping-membership") {
        error(
          400,
          LL.admin.users.cannotMergeOverlapping({
            type: block.membershipTypeId,
            startDate: formatDate(block.startTime, event.locals.locale),
            endDate: formatDate(block.endTime, event.locals.locale),
          }),
        );
      }
      error(
        400,
        LL.admin.users.cannotMergeBothUsedApps({
          primaryApps: block.primaryApps.join(", "),
          secondaryApps: block.secondaryApps.join(", "),
        }),
      );
    }

    return {
      success: true,
      message: `Successfully merged ${confirmSecondaryEmail} into ${confirmPrimaryEmail}`,
    };
  },
);

/** Apps each account has signed in to: the account with apps keeps its row, and both having apps blocks the merge. */
export const mergeAppUsage = query(mergeMeetingConflictsSchema, async ({ primaryUserId, secondaryUserId }) => {
  const event = getRequestEvent();
  if (!event.locals.session || !userHasAdminWriteAccess(event.locals.user)) {
    error(404, getLL(event.locals.locale).error.resourceNotFound());
  }
  const apps = await appsUsedBy(db, [primaryUserId, secondaryUserId]);
  return { primary: apps.get(primaryUserId) ?? [], secondary: apps.get(secondaryUserId) ?? [] };
});

/** Meetings both accounts attended; merging them is allowed but usually means the accounts were used wrongly. */
export const mergeMeetingConflicts = query(mergeMeetingConflictsSchema, async ({ primaryUserId, secondaryUserId }) => {
  const event = getRequestEvent();
  if (!event.locals.session || !userHasAdminWriteAccess(event.locals.user)) {
    error(404, getLL(event.locals.locale).error.resourceNotFound());
  }
  const attendees = await db
    .select({ meetingId: table.meetingAttendee.meetingId, userId: table.meetingAttendee.userId })
    .from(table.meetingAttendee)
    .where(inArray(table.meetingAttendee.userId, [primaryUserId, secondaryUserId]));
  const primaryMeetings = new Set(attendees.filter((a) => a.userId === primaryUserId).map((a) => a.meetingId));
  const shared = [
    ...new Set(
      attendees.filter((a) => a.userId === secondaryUserId && primaryMeetings.has(a.meetingId)).map((a) => a.meetingId),
    ),
  ];
  if (!shared.length) return [];
  return db
    .select({ id: table.meeting.id, title: table.meeting.title })
    .from(table.meeting)
    .where(inArray(table.meeting.id, shared));
});

/** Both accounts' memberships, for the year strip in the merge dialog. */
export const mergeMembershipHistory = query(mergeMeetingConflictsSchema, async ({ primaryUserId, secondaryUserId }) => {
  const event = getRequestEvent();
  if (!event.locals.session || !userHasAdminWriteAccess(event.locals.user)) {
    error(404, getLL(event.locals.locale).error.resourceNotFound());
  }
  const history = await getMembershipHistory(db, [primaryUserId, secondaryUserId]);
  return { primary: history.get(primaryUserId) ?? [], secondary: history.get(secondaryUserId) ?? [] };
});
