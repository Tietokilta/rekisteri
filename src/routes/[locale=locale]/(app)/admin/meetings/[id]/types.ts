export type AttendeeRow = {
  id: string;
  userId: string | null;
  displayName: string;
  isGuest: boolean;
  typeId: string | null;
  status: "present" | "pending" | "away";
  physicalPresent: boolean;
  lastActionAt: Date | null;
  conflicts: number;
};

export type RecordTarget = { attendeeId: string } | { userId: string } | { guestName: string };

export type CorrectionTarget = { kind: "edit"; eventId: string } | { kind: "add"; attendeeId?: string };

export { remoteErrorMessage } from "#lib/utils.js";
