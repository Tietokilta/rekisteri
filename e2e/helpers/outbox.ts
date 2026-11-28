import fs from "node:fs";

export type SentEmail = { to: string; subject: string; text: string };

/** Emails the app sent to an address, read from the outbox file it writes in test mode. */
export function sentEmailsTo(to: string): SentEmail[] {
  const file = process.env.TEST_EMAIL_OUTBOX;
  if (!file) throw new Error("TEST_EMAIL_OUTBOX not set");
  if (!fs.existsSync(file)) return [];
  return fs
    .readFileSync(file, "utf8")
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line) as SentEmail)
    .filter((email) => email.to === to);
}
