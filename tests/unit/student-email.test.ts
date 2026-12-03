import { describe, expect, it } from "vitest";
import type { SecondaryEmail } from "#lib/server/db/schema.js";
import { isStudentEmail, pickStudentEmail } from "#lib/server/auth/secondary-email.js";

const DAY = 24 * 60 * 60 * 1000;

function secondary(email: string, values: Partial<SecondaryEmail> = {}): SecondaryEmail {
  return {
    id: email,
    userId: "user",
    email,
    domain: email.split("@", 2)[1] ?? "",
    verifiedAt: null,
    expiresAt: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...values,
  };
}

const valid = (email: string) =>
  secondary(email, { verifiedAt: new Date(), expiresAt: new Date(Date.now() + 100 * DAY) });
const expired = (email: string) =>
  secondary(email, { verifiedAt: new Date(Date.now() - 300 * DAY), expiresAt: new Date(Date.now() - DAY) });
const unverified = (email: string) => secondary(email);

describe("isStudentEmail", () => {
  it.for(["teekkari@aalto.fi", "Teekkari@Aalto.FI"])("accepts %s", (email) => {
    expect(isStudentEmail(email)).toBe(true);
  });

  it.for(["someone@example.com", "someone@notaalto.fi", "someone@aalto.fi.example.com", "aalto.fi@example.com"])(
    "rejects %s",
    (email) => {
      expect(isStudentEmail(email)).toBe(false);
    },
  );
});

describe("pickStudentEmail", () => {
  it("uses an aalto.fi primary email, which doesn't expire", () => {
    expect(pickStudentEmail("teekkari@aalto.fi", [expired("old@aalto.fi")])).toEqual({
      hasValidAaltoEmail: true,
      hasExpiredAaltoEmail: false,
      aaltoEmailExpiry: null,
      validAaltoEmail: "teekkari@aalto.fi",
      expiredAaltoEmail: null,
    });
  });

  it("has nothing without an aalto.fi address", () => {
    expect(pickStudentEmail("someone@example.com", [valid("other@example.com")])).toMatchObject({
      hasValidAaltoEmail: false,
      hasExpiredAaltoEmail: false,
      validAaltoEmail: null,
      expiredAaltoEmail: null,
    });
  });

  it("doesn't count an unverified address", () => {
    expect(pickStudentEmail("someone@example.com", [unverified("typo@aalto.fi")])).toMatchObject({
      hasValidAaltoEmail: false,
      hasExpiredAaltoEmail: false,
    });
  });

  it("asks to renew an expired address", () => {
    const old = expired("old@aalto.fi");
    expect(pickStudentEmail("someone@example.com", [old])).toEqual({
      hasValidAaltoEmail: false,
      hasExpiredAaltoEmail: true,
      aaltoEmailExpiry: old.expiresAt,
      validAaltoEmail: null,
      expiredAaltoEmail: "old@aalto.fi",
    });
  });

  // E.g. a mistyped address left behind before verifying the right one
  it.for([
    ["typo first", [unverified("typo@aalto.fi"), expired("old@aalto.fi"), valid("right@aalto.fi")]],
    ["valid first", [valid("right@aalto.fi"), unverified("typo@aalto.fi"), expired("old@aalto.fi")]],
    ["expired first", [expired("old@aalto.fi"), valid("right@aalto.fi"), unverified("typo@aalto.fi")]],
  ] as const)("prefers the valid address over others (%s)", ([, emails]) => {
    expect(pickStudentEmail("someone@example.com", [...emails])).toMatchObject({
      hasValidAaltoEmail: true,
      hasExpiredAaltoEmail: false,
      validAaltoEmail: "right@aalto.fi",
      expiredAaltoEmail: null,
    });
  });
});
