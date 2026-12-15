import { describe, it, expect } from "vitest";
import {
  grantedScopes,
  sessionUser,
  unresolvableReason,
  type LoginInteraction,
} from "../../src/lib/server/oidc/login-decision";

const NOW = Date.parse("2026-06-01T12:00:00Z");
const IAT = NOW / 1000 - 60; // the interaction started a minute ago
const user = { id: "user-a" };

function interaction(reasons: string[], params: Record<string, unknown> = {}, name = "login"): LoginInteraction {
  return { iat: IAT, params, prompt: { name, reasons } };
}

function signedIn(createdAt: number) {
  return { user, session: { createdAt: new Date(createdAt) } };
}

function idToken(sub: string) {
  return `header.${Buffer.from(JSON.stringify({ sub })).toString("base64url")}.signature`;
}

describe("grantedScopes", () => {
  it.for([
    { requested: "openid profile", client: ["profile", "email"], granted: ["openid", "profile"] },
    { requested: "openid profile email", client: ["profile"], granted: ["openid", "profile"] },
    { requested: "openid unknown", client: [], granted: ["openid"] },
    { requested: undefined, client: ["profile"], granted: [] },
  ])("grants $granted for $requested from a client allowed $client", ({ requested, client, granted }) => {
    expect(grantedScopes(requested, client)).toEqual(granted);
  });
});

describe("unresolvableReason", () => {
  it("ends a login prompt the page can't satisfy", () => {
    expect(unresolvableReason(interaction(["no_session", "essential_acrs"]))).toBe("essential_acrs");
  });

  it("lets the page handle the sign-in reasons", () => {
    const reasons = [
      "no_session",
      "login_prompt",
      "max_age",
      "id_token_hint",
      "rekisteri_session",
      "active_membership",
      "client_access",
    ];
    expect(unresolvableReason(interaction(reasons))).toBeUndefined();
  });

  it("ignores reasons of the consent prompt", () => {
    expect(unresolvableReason(interaction(["op_scopes_missing"], {}, "consent"))).toBeUndefined();
  });
});

describe("sessionUser", () => {
  const beforeInteraction = NOW - 3_600_000;
  const duringInteraction = (IAT + 1) * 1000;

  it("is null when nobody is signed in", () => {
    expect(sessionUser({ user: null, session: null }, interaction([]), NOW)).toBeNull();
  });

  it("returns the signed-in user and when they signed in", () => {
    expect(sessionUser(signedIn(beforeInteraction + 400), interaction(["consent"]), NOW)).toEqual({
      user,
      authTime: Math.floor((beforeInteraction + 400) / 1000),
    });
  });

  it.for([
    { when: "before the interaction", createdAt: beforeInteraction, ok: false },
    // iat is in whole seconds, so a sign-in during that second may have been before the interaction
    { when: "in the interaction's first second", createdAt: IAT * 1000 + 999, ok: false },
    { when: "during the interaction", createdAt: duringInteraction, ok: true },
  ])("prompt=login with a sign-in $when: ok=$ok", ({ createdAt, ok }) => {
    expect(sessionUser(signedIn(createdAt), interaction(["login_prompt"]), NOW) !== null).toBe(ok);
  });

  it.for([
    { when: "too long ago", maxAge: "300", createdAt: NOW - 600_000, ok: false },
    { when: "within max_age", maxAge: "300", createdAt: NOW - 200_000, ok: true },
    { when: "during the interaction", maxAge: "0", createdAt: duringInteraction, ok: true },
  ])("max_age=$maxAge with a sign-in $when: ok=$ok", ({ maxAge, createdAt, ok }) => {
    expect(sessionUser(signedIn(createdAt), interaction(["max_age"], { max_age: maxAge }), NOW) !== null).toBe(ok);
  });

  it.for([
    { hinted: "the signed-in user", hint: idToken("user-a"), ok: true },
    { hinted: "another user", hint: idToken("user-b"), ok: false },
    { hinted: "nobody readable", hint: "not-a-jwt", ok: false },
  ])("id_token_hint for $hinted: ok=$ok", ({ hint, ok }) => {
    const result = sessionUser(
      signedIn(beforeInteraction),
      interaction(["id_token_hint"], { id_token_hint: hint }),
      NOW,
    );
    expect(result !== null).toBe(ok);
  });
});
