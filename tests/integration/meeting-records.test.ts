import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { eq } from "drizzle-orm";
import { createTestDatabase, stopTestDatabase, type TestDatabase } from "../utils/db";
import * as table from "#lib/server/db/schema.js";
import {
  editMeetingRecess,
  editMeetingTimes,
  recordMeetingEvent,
  recordMeetingReopen,
  recordMeetingStart,
  updateMeetingAttendee,
} from "#lib/server/attendance/meeting.js";

vi.mock("$app/env", () => ({ dev: false, building: false, browser: false, version: "test" }));

const MINUTE = 60_000;
const DAY = 86_400_000;
const MEMBER_TYPE = "meeting-member";

/** Attendance rules the meeting page relies on, run against the real server module and Postgres. */
describe("meeting records", () => {
  let testDb: TestDatabase;
  const actorId = crypto.randomUUID();
  let membershipId: string;

  beforeAll(async () => {
    testDb = await createTestDatabase();
    await testDb.db.insert(table.user).values({ id: actorId, email: `actor-${actorId}@example.com` });
    await testDb.db.insert(table.membershipType).values({ id: MEMBER_TYPE, name: { fi: "Jäsen", en: "Member" } });
    membershipId = crypto.randomUUID();
    await testDb.db.insert(table.membership).values({
      id: membershipId,
      membershipTypeId: MEMBER_TYPE,
      startTime: new Date(Date.now() - 100 * DAY),
      endTime: new Date(Date.now() + 100 * DAY),
    });
  });

  afterAll(async () => {
    if (testDb) await stopTestDatabase(testDb);
  });

  async function createMeeting(values: Partial<typeof table.meeting.$inferInsert> = {}) {
    const id = crypto.randomUUID();
    await testDb.db.insert(table.meeting).values({
      id,
      title: "Kokous",
      createdAt: new Date(Date.now() - 60 * MINUTE),
      scheduledStartsAt: new Date(Date.now() - 30 * MINUTE),
      startsAt: new Date(Date.now() - 20 * MINUTE),
      ...values,
    });
    return id;
  }

  async function createUser(values: Partial<typeof table.user.$inferInsert> = {}) {
    const id = crypto.randomUUID();
    await testDb.db
      .insert(table.user)
      .values({ id, email: `meeting-${id}@example.com`, firstNames: "Meeting", lastName: "Tester", ...values });
    return id;
  }

  async function addAttendee(meetingId: string, values: Partial<typeof table.meetingAttendee.$inferInsert> = {}) {
    const id = crypto.randomUUID();
    await testDb.db.insert(table.meetingAttendee).values({ id, meetingId, displayName: `Vieras ${id}`, ...values });
    return id;
  }

  async function addEntry(
    meetingId: string,
    attendeeId: string,
    effectiveAt: Date,
    membershipTypeId: string | null = null,
  ) {
    const id = crypto.randomUUID();
    await testDb.db.insert(table.meetingAttendanceEvent).values({
      id,
      meetingId,
      attendeeId,
      direction: "in",
      source: "manual",
      membershipTypeId,
      effectiveAt,
    });
    return id;
  }

  function eventsOf(meetingId: string) {
    return testDb.db.query.meetingAttendanceEvent.findMany({
      where: { meetingId },
      orderBy: { effectiveAt: "asc" },
    });
  }

  function auditOf(targetId: string) {
    return testDb.db.select().from(table.auditLog).where(eq(table.auditLog.targetId, targetId));
  }

  describe("recordMeetingEvent", () => {
    it("records a retried scan once and returns the stored event", async () => {
      const meetingId = await createMeeting();
      const userId = await createUser();
      const scan = {
        id: crypto.randomUUID(),
        meetingId,
        actorId,
        direction: "in" as const,
        source: "scan" as const,
        target: { userId },
      };

      const first = await recordMeetingEvent(testDb.db, scan);
      const retry = await recordMeetingEvent(testDb.db, scan);

      expect(retry.id).toBe(first.id);
      expect(retry.attendee.id).toBe(first.attendee.id);
      expect((await eventsOf(meetingId)).map((event) => [event.id, event.direction])).toEqual([[scan.id, "in"]]);
    });

    it("rejects an event id reused for a different action", async () => {
      const meetingId = await createMeeting();
      const userId = await createUser();
      const scan = {
        id: crypto.randomUUID(),
        meetingId,
        actorId,
        direction: "in" as const,
        source: "scan" as const,
        target: { userId },
      };
      await recordMeetingEvent(testDb.db, scan);

      await expect(recordMeetingEvent(testDb.db, { ...scan, direction: "out" })).rejects.toThrow(
        "Event ID already used for a different action",
      );
    });

    it("checks people in long before the scheduled start, but bounds back-dated entries", async () => {
      const meetingId = await createMeeting({
        createdAt: new Date(Date.now() + DAY),
        scheduledStartsAt: new Date(Date.now() + 14 * DAY),
        startsAt: null,
      });

      const live = await recordMeetingEvent(testDb.db, {
        id: crypto.randomUUID(),
        meetingId,
        actorId,
        direction: "in",
        source: "manual",
        target: { guestName: "  Aikainen  " },
      });
      expect(live.attendee.displayName).toBe("Aikainen");

      await expect(
        recordMeetingEvent(testDb.db, {
          id: crypto.randomUUID(),
          meetingId,
          actorId,
          direction: "out",
          source: "correction",
          note: "Missed exit",
          effectiveAt: new Date(Date.now() - MINUTE),
          target: { attendeeId: live.attendeeId },
        }),
      ).rejects.toThrow("Event time is before the meeting");
    });

    it("rejects live actions on a closed meeting and repeated directions", async () => {
      const closed = await createMeeting({ closedAt: new Date(Date.now() - MINUTE) });
      const open = await createMeeting();
      const event = (
        meetingId: string,
        direction: "in" | "out",
        target: { guestName: string } | { attendeeId: string },
      ) =>
        recordMeetingEvent(testDb.db, {
          id: crypto.randomUUID(),
          meetingId,
          actorId,
          direction,
          source: "manual",
          target,
        });

      await expect(event(closed, "in", { guestName: "Myöhäinen" })).rejects.toThrow("Meeting is closed");
      const entered = await event(open, "in", { guestName: "Paikalla" });
      await expect(event(open, "in", { attendeeId: entered.attendeeId })).rejects.toThrow("Already present");
      await event(open, "out", { attendeeId: entered.attendeeId });
      await expect(event(open, "out", { attendeeId: entered.attendeeId })).rejects.toThrow("Already absent");
    });

    it("snapshots an active member's type and stores the preferred name", async () => {
      const meetingId = await createMeeting();
      const memberId = await createUser({ preferredName: "Mitti" });
      await testDb.db
        .insert(table.member)
        .values({ id: crypto.randomUUID(), userId: memberId, membershipId, status: "active" });
      const guestUserId = await createUser();

      const member = await recordMeetingEvent(testDb.db, {
        id: crypto.randomUUID(),
        meetingId,
        actorId,
        direction: "in",
        source: "scan",
        target: { userId: memberId },
      });
      const guest = await recordMeetingEvent(testDb.db, {
        id: crypto.randomUUID(),
        meetingId,
        actorId,
        direction: "in",
        source: "scan",
        target: { userId: guestUserId },
      });

      expect(member).toMatchObject({ membershipTypeId: MEMBER_TYPE, attendee: { membershipTypeId: MEMBER_TYPE } });
      expect(member.attendee.displayName).toBe("Mitti Tester");
      expect(guest).toMatchObject({ membershipTypeId: null, attendee: { membershipTypeId: null } });
      const attendees = await testDb.db.query.meetingAttendee.findMany({ where: { meetingId } });
      expect(attendees.map((row) => [row.userId, row.membershipTypeId])).toEqual(
        expect.arrayContaining([
          [memberId, MEMBER_TYPE],
          [guestUserId, null],
        ]),
      );
    });
  });

  describe("updateMeetingAttendee", () => {
    it("renames a guest without changing entries, with one audit row", async () => {
      const meetingId = await createMeeting();
      const attendeeId = await addAttendee(meetingId, { displayName: "Typo" });
      await addEntry(meetingId, attendeeId, new Date(Date.now() - 10 * MINUTE));

      await updateMeetingAttendee(testDb.db, {
        meetingId,
        attendeeId,
        actorId,
        target: { guestName: " Korjattu " },
        reason: "Typo at the door",
      });

      const attendee = await testDb.db.query.meetingAttendee.findFirst({ where: { id: attendeeId } });
      expect(attendee?.displayName).toBe("Korjattu");
      expect((await eventsOf(meetingId)).map((event) => [event.attendeeId, event.membershipTypeId])).toEqual([
        [attendeeId, null],
      ]);
      expect((await auditOf(attendeeId)).map((row) => row.action)).toEqual(["meeting.attendee_update"]);
    });

    it("keeps a resigned member's own entries when merging a guest into them", async () => {
      const userId = await createUser();
      await testDb.db
        .insert(table.member)
        .values({ id: crypto.randomUUID(), userId, membershipId, status: "resigned" });
      const startsAt = new Date(Date.now() - 50 * DAY);
      const meetingId = await createMeeting({
        createdAt: new Date(startsAt.getTime() - DAY),
        scheduledStartsAt: startsAt,
        startsAt,
        closedAt: new Date(startsAt.getTime() + 2 * 3_600_000),
      });
      const memberRowId = await addAttendee(meetingId, { userId, displayName: "Meeting Tester" });
      const guestRowId = await addAttendee(meetingId);
      await addEntry(meetingId, memberRowId, startsAt, MEMBER_TYPE);
      await addEntry(meetingId, guestRowId, new Date(startsAt.getTime() + 30 * MINUTE));

      const result = await updateMeetingAttendee(testDb.db, {
        meetingId,
        attendeeId: guestRowId,
        actorId,
        target: { userId },
        reason: "Member was added as a guest",
      });

      expect(result.attendeeId).toBe(memberRowId);
      const attendees = await testDb.db.query.meetingAttendee.findMany({ where: { meetingId } });
      expect(attendees.map((row) => row.id)).toEqual([memberRowId]);
      // The member's own entry keeps its snapshot; the moved guest entry is recalculated (no active membership now)
      expect((await eventsOf(meetingId)).map((event) => [event.attendeeId, event.membershipTypeId])).toEqual([
        [memberRowId, MEMBER_TYPE],
        [memberRowId, null],
      ]);
    });

    it("takes the merged attendee's type from entries that are still in effect", async () => {
      const meetingId = await createMeeting();
      const userId = await createUser();
      const guestRowId = await addAttendee(meetingId);
      const memberRowId = await addAttendee(meetingId, { userId, displayName: "Meeting Tester" });
      await addEntry(meetingId, guestRowId, new Date(Date.now() - 10 * MINUTE));
      await addEntry(meetingId, memberRowId, new Date(Date.now() - 8 * MINUTE), MEMBER_TYPE);
      const undoneAt = new Date(Date.now() - 5 * MINUTE);
      const undoneId = await addEntry(meetingId, memberRowId, undoneAt, "other-type");
      await testDb.db.insert(table.meetingAttendanceEventCorrection).values({
        id: crypto.randomUUID(),
        eventId: undoneId,
        revision: 1,
        attendeeId: memberRowId,
        direction: "in",
        effectiveAt: undoneAt,
        membershipTypeId: "other-type",
        voided: true,
        reason: "Undo",
      });

      await updateMeetingAttendee(testDb.db, {
        meetingId,
        attendeeId: guestRowId,
        actorId,
        target: { userId },
        reason: "Member was added as a guest",
      });

      const attendee = await testDb.db.query.meetingAttendee.findFirst({ where: { id: memberRowId } });
      expect(attendee?.membershipTypeId).toBe(MEMBER_TYPE);
    });
  });

  describe("editMeetingRecess", () => {
    async function meetingWithRecess(startsAt: Date, recess: { startedAt: Date; endedAt: Date | null }) {
      const meetingId = await createMeeting({ startsAt });
      const recessId = crypto.randomUUID();
      await testDb.db.insert(table.meetingRecess).values({ id: recessId, meetingId, mode: "track_exits", ...recess });
      return { meetingId, recessId };
    }

    const edit = (meetingId: string, recessId: string, startedAt: Date, endedAt: Date | null) =>
      editMeetingRecess(testDb.db, {
        meetingId,
        recessId,
        actorId,
        mode: "track_exits",
        startedAt,
        endedAt,
        cancelled: false,
        reason: "Fix recess time",
      });

    it("snaps a start in the meeting's start minute to the exact start", async () => {
      const startsAt = new Date(Math.floor((Date.now() - 20 * MINUTE) / MINUTE) * MINUTE + 40_000);
      const { meetingId, recessId } = await meetingWithRecess(startsAt, {
        startedAt: new Date(startsAt.getTime() + 5 * MINUTE),
        endedAt: new Date(startsAt.getTime() + 10 * MINUTE),
      });

      // The time input only has minutes, so the start minute arrives as hh:mm:00
      const [recess] = await edit(
        meetingId,
        recessId,
        new Date(startsAt.getTime() - 40_000),
        new Date(startsAt.getTime() + 10 * MINUTE),
      );

      expect(recess?.startedAt.getTime()).toBe(startsAt.getTime());
      expect((await auditOf(recessId)).map((row) => row.action)).toEqual(["meeting.recess_correct"]);
    });

    it("rejects a recess that ends when it starts", async () => {
      const startsAt = new Date(Date.now() - 20 * MINUTE);
      const startedAt = new Date(Date.now() - 10 * MINUTE);
      const { meetingId, recessId } = await meetingWithRecess(startsAt, {
        startedAt,
        endedAt: new Date(startedAt.getTime() + 5 * MINUTE),
      });

      await expect(edit(meetingId, recessId, startedAt, startedAt)).rejects.toThrow("Invalid recess times");
    });

    it("rejects overlapping recesses", async () => {
      const startsAt = new Date(Date.now() - 30 * MINUTE);
      const { meetingId, recessId } = await meetingWithRecess(startsAt, {
        startedAt: new Date(Date.now() - 20 * MINUTE),
        endedAt: new Date(Date.now() - 15 * MINUTE),
      });
      await testDb.db.insert(table.meetingRecess).values({
        id: crypto.randomUUID(),
        meetingId,
        mode: "reset_all",
        startedAt: new Date(Date.now() - 10 * MINUTE),
        endedAt: new Date(Date.now() - 5 * MINUTE),
      });

      await expect(
        edit(meetingId, recessId, new Date(Date.now() - 20 * MINUTE), new Date(Date.now() - 8 * MINUTE)),
      ).rejects.toThrow("Recesses cannot overlap");
    });
  });

  describe("editMeetingTimes", () => {
    const edit = (meetingId: string, startsAt: Date | null) =>
      editMeetingTimes(testDb.db, {
        meetingId,
        actorId,
        scheduledStartsAt: new Date(Date.now() - 30 * MINUTE),
        startsAt,
      });

    it("keeps the actual start before the first recess while allowing earlier check-ins", async () => {
      const meetingId = await createMeeting();
      const recessAt = new Date(Date.now() - 10 * MINUTE);
      await testDb.db
        .insert(table.meetingRecess)
        .values({ id: crypto.randomUUID(), meetingId, mode: "track_exits", startedAt: recessAt });
      await addEntry(meetingId, await addAttendee(meetingId), new Date(recessAt.getTime() - 5 * MINUTE));

      await expect(edit(meetingId, null)).rejects.toThrow("Actual start must be before the first recess");
      await expect(edit(meetingId, new Date(recessAt.getTime() + 5 * MINUTE))).rejects.toThrow(
        "Actual start must be before the first recess",
      );
      const startsAt = new Date(recessAt.getTime() - 2 * MINUTE);
      await edit(meetingId, startsAt);

      const meeting = await testDb.db.query.meeting.findFirst({ where: { id: meetingId } });
      expect(meeting?.startsAt?.getTime()).toBe(startsAt.getTime());
      expect((await auditOf(meetingId)).map((row) => row.action)).toEqual(["meeting.times_update"]);
    });

    it("does not clear the actual start after recording attendance", async () => {
      const meetingId = await createMeeting();
      await addEntry(meetingId, await addAttendee(meetingId), new Date(Date.now() - 10 * MINUTE));

      await expect(edit(meetingId, null)).rejects.toThrow("Actual start cannot be cleared after recording attendance");
    });

    it("keeps the actual start before closure and not in the future", async () => {
      const closedAt = new Date(Date.now() - 5 * MINUTE);
      const closed = await createMeeting({ closedAt });

      await expect(edit(closed, new Date(closedAt.getTime() + MINUTE))).rejects.toThrow(
        "Actual start must be before meeting closure",
      );
      await expect(edit(await createMeeting(), new Date(Date.now() + 5 * MINUTE))).rejects.toThrow(
        "Actual start cannot be in the future",
      );
    });
  });

  describe("meeting lifecycle", () => {
    it("starts a meeting once", async () => {
      const meetingId = await createMeeting({ startsAt: null });

      await recordMeetingStart(testDb.db, meetingId, actorId);
      const started = await testDb.db.query.meeting.findFirst({ where: { id: meetingId } });
      await recordMeetingStart(testDb.db, meetingId, actorId);

      const meeting = await testDb.db.query.meeting.findFirst({ where: { id: meetingId } });
      expect(started?.startsAt).toBeInstanceOf(Date);
      expect(meeting?.startsAt).toEqual(started?.startsAt);
      expect((await auditOf(meetingId)).map((row) => row.action)).toEqual(["meeting.times_update"]);
    });

    it("reopens a meeting closed days ago, with an audit row", async () => {
      const meetingId = await createMeeting({
        createdAt: new Date(Date.now() - 3 * DAY),
        closedAt: new Date(Date.now() - 2 * DAY),
      });

      await recordMeetingReopen(testDb.db, meetingId, actorId);

      const meeting = await testDb.db.query.meeting.findFirst({ where: { id: meetingId } });
      expect(meeting?.closedAt).toBeNull();
      expect((await auditOf(meetingId)).map((row) => row.action)).toEqual(["meeting.reopen"]);
      await expect(recordMeetingReopen(testDb.db, meetingId, actorId)).rejects.toThrow("Meeting is not closed");
    });
  });
});
