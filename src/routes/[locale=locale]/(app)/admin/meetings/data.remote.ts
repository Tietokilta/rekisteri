import { error } from "@sveltejs/kit";
import { command, form, getRequestEvent } from "$app/server";
import { db } from "#lib/server/db/index.js";
import * as table from "#lib/server/db/schema.js";
import {
  correctMeetingEvent,
  editMeetingRecess,
  editMeetingTimes,
  endMeetingRecess,
  recordMeetingClose,
  recordMeetingEvent,
  recordMeetingReopen,
  recordMeetingStart,
  startMeetingRecess,
  updateMeetingAttendee,
  type AttendanceTarget,
} from "#lib/server/attendance/meeting.js";
import { userHasAdminWriteAccess } from "#lib/server/auth/admin.js";
import { verifyQrToken } from "#lib/server/attendance/qr-token.js";
import { getLL } from "#lib/server/i18n.js";
import {
  addMissedActionSchema,
  correctEventSchema,
  createMeetingSchema,
  editRecessSchema,
  meetingIdSchema,
  quickCorrectEventSchema,
  recordAttendanceSchema,
  scanAttendanceSchema,
  startRecessSchema,
  updateAttendeeSchema,
  updateMeetingTimesSchema,
} from "./schema";

function requireActor() {
  const event = getRequestEvent();
  const actorId = event.locals.user?.id;
  if (!event.locals.session || !actorId || !userHasAdminWriteAccess(event.locals.user)) error(404, "Not found");
  return actorId;
}

function message(cause: unknown, fallback: string) {
  return cause instanceof Error ? cause.message : fallback;
}

/** Form results: `{ success: false, message }` for expected failures, so the sheet can stay open and show them. */
type FormResult = { success: true } | { success: false; message: string };

export const createMeeting = form(createMeetingSchema, async (data) => {
  const actorId = requireActor();
  const id = crypto.randomUUID();
  await db
    .insert(table.meeting)
    .values({ id, title: data.title, scheduledStartsAt: new Date(data.scheduledStartsAt), createdBy: actorId });
  return { success: true, id };
});

export const updateMeetingTimes = form(updateMeetingTimesSchema, async (data): Promise<FormResult> => {
  const actorId = requireActor();
  try {
    await editMeetingTimes(db, {
      meetingId: data.meetingId,
      actorId,
      scheduledStartsAt: new Date(data.scheduledStartsAt),
      startsAt: data.startsAt ? new Date(data.startsAt) : null,
    });
  } catch (cause) {
    return { success: false, message: message(cause, "Could not update meeting times") };
  }
  return { success: true };
});

export const startMeeting = command(meetingIdSchema, async ({ meetingId }) => {
  const actorId = requireActor();
  await recordMeetingStart(db, meetingId, actorId);
});

export const closeMeeting = command(meetingIdSchema, async ({ meetingId }) => {
  const actorId = requireActor();
  try {
    await recordMeetingClose(db, meetingId, actorId);
  } catch (cause) {
    error(400, message(cause, "Could not close meeting"));
  }
});

export const reopenMeeting = command(meetingIdSchema, async ({ meetingId }) => {
  const actorId = requireActor();
  try {
    await recordMeetingReopen(db, meetingId, actorId);
  } catch (cause) {
    error(400, message(cause, "Could not reopen meeting"));
  }
});

export const startRecess = command(startRecessSchema, async ({ meetingId, mode }) => {
  const actorId = requireActor();
  try {
    await startMeetingRecess(db, meetingId, actorId, mode);
  } catch (cause) {
    error(400, message(cause, "Could not start recess"));
  }
});

export const endRecess = command(meetingIdSchema, async ({ meetingId }) => {
  const actorId = requireActor();
  try {
    await endMeetingRecess(db, meetingId, actorId);
  } catch (cause) {
    error(400, message(cause, "Could not end recess"));
  }
});

export const recordAttendance = command(recordAttendanceSchema, async (data) => {
  const actorId = requireActor();
  const target: AttendanceTarget = data.attendeeId
    ? { attendeeId: data.attendeeId }
    : data.userId
      ? { userId: data.userId }
      : { guestName: data.guestName ?? "" };
  try {
    const recorded = await recordMeetingEvent(db, {
      id: data.eventId,
      meetingId: data.meetingId,
      actorId,
      direction: data.direction,
      source: "manual",
      target,
    });
    return { eventId: recorded.id };
  } catch (cause) {
    error(400, message(cause, "Could not record attendance"));
  }
});

export const scanAttendance = command(scanAttendanceSchema, async (data) => {
  const actorId = requireActor();
  if (data.operatorId !== actorId) error(403, "Scan belongs to another operator");
  const LL = getLL(getRequestEvent().locals.locale);
  const userId = await verifyQrToken(data.token);
  if (!userId) error(422, LL.admin.verifyQr.invalidQr());

  try {
    const recorded = await recordMeetingEvent(db, {
      id: data.eventId,
      meetingId: data.meetingId,
      actorId,
      direction: data.direction,
      source: "scan",
      target: { userId },
    });
    // The attendee keeps the type from their latest entry, so a check-out shows it too
    return {
      eventId: recorded.id,
      displayName: recorded.attendee.displayName,
      membershipTypeId: recorded.attendee.membershipTypeId,
    };
  } catch (cause) {
    if (cause instanceof Error) {
      if (cause.message === "Already present") error(409, LL.admin.meetings.scanAlreadyIn());
      if (cause.message === "Already absent") error(409, LL.admin.meetings.scanAlreadyOut());
      if (cause.message === "Meeting is closed") error(409, LL.admin.meetings.scanClosed());
    }
    error(400, message(cause, "Could not record QR attendance"));
  }
});

export const addMissedAction = form(addMissedActionSchema, async (data): Promise<FormResult> => {
  const actorId = requireActor();
  try {
    await recordMeetingEvent(db, {
      id: data.eventId,
      meetingId: data.meetingId,
      actorId,
      direction: data.direction,
      source: "correction",
      note: data.note,
      effectiveAt: new Date(data.effectiveAt),
      target: { attendeeId: data.attendeeId },
    });
  } catch (cause) {
    return { success: false, message: message(cause, "Could not record attendance") };
  }
  return { success: true };
});

export const correctEvent = form(correctEventSchema, async (data): Promise<FormResult> => {
  const actorId = requireActor();
  try {
    await correctMeetingEvent(db, {
      eventId: data.eventId,
      meetingId: data.meetingId,
      actorId,
      reason: data.reason,
      operation: data.operation,
      attendeeId: data.operation === "replace" ? data.attendeeId : undefined,
      direction: data.operation === "replace" ? data.direction : undefined,
      effectiveAt: data.operation === "replace" ? new Date(data.effectiveAt) : undefined,
    });
  } catch (cause) {
    return { success: false, message: message(cause, "Could not correct action") };
  }
  return { success: true };
});

export const quickCorrectEvent = command(quickCorrectEventSchema, async (data) => {
  const actorId = requireActor();
  try {
    const correction = await correctMeetingEvent(db, {
      eventId: data.eventId,
      meetingId: data.meetingId,
      actorId,
      reason: data.reason,
      operation: data.operation,
    });
    return { correctionId: correction?.id };
  } catch (cause) {
    error(400, message(cause, "Could not correct action"));
  }
});

export const editRecess = form(editRecessSchema, async (data): Promise<FormResult> => {
  const actorId = requireActor();
  try {
    await editMeetingRecess(db, {
      meetingId: data.meetingId,
      recessId: data.recessId,
      actorId,
      mode: data.mode,
      startedAt: new Date(data.startedAt),
      endedAt: data.endedAt ? new Date(data.endedAt) : null,
      cancelled: data.cancelled === "true",
      reason: data.reason,
    });
  } catch (cause) {
    return { success: false, message: message(cause, "Could not correct recess") };
  }
  return { success: true };
});

export const updateAttendee = form(updateAttendeeSchema, async (data): Promise<FormResult> => {
  const actorId = requireActor();
  try {
    await updateMeetingAttendee(db, {
      meetingId: data.meetingId,
      attendeeId: data.attendeeId,
      actorId,
      target: data.userId ? { userId: data.userId } : { guestName: data.guestName },
      reason: data.reason,
    });
  } catch (cause) {
    return { success: false, message: message(cause, "Could not update attendee") };
  }
  return { success: true };
});
