import { describe, expect, it } from "vitest";
import { consumeSignInNext, setSignInNextCookie, signInRestartHref } from "#lib/server/auth/sign-in-next.js";
import { cookieJar, fakeRequestEvent } from "../utils/request-event";

// The sign-in steps are separate requests from one browser, so they share a cookie jar
function browser() {
  const jar = cookieJar();
  return (locale: "fi" | "en" = "fi") => fakeRequestEvent({ locals: { locale }, cookies: jar }).event;
}

describe("where sign-in continues", () => {
  it("returns to the page the user tried to open, once", () => {
    const request = browser();
    setSignInNextCookie(request(), "/fi/new");

    expect(consumeSignInNext(request())).toBe("/fi/new");
    expect(consumeSignInNext(request())).toBe("/fi");
  });

  it("keeps the target when going back to change the email", () => {
    const request = browser();
    setSignInNextCookie(request(), "/fi/new");
    expect(signInRestartHref(request())).toBe("/fi/sign-in?next=%2Ffi%2Fnew");

    expect(signInRestartHref(browser()())).toBe("/fi/sign-in");
  });

  it("doesn't let an abandoned sign-in decide where a later one goes", () => {
    const request = browser();
    setSignInNextCookie(request(), "/fi/new");
    // A later sign-in started without a target
    setSignInNextCookie(request(), null);

    expect(consumeSignInNext(request())).toBe("/fi");
  });

  it("ignores off-site targets", () => {
    const request = browser();
    setSignInNextCookie(request(), "/fi/new");
    setSignInNextCookie(request(), "//evil.example/fi");

    expect(consumeSignInNext(request())).toBe("/fi");
  });

  it("goes to the front page in the language signed in with", () => {
    const request = browser();
    setSignInNextCookie(request(), "/fi/new");
    expect(consumeSignInNext(request("en"))).toBe("/en/new");
    expect(consumeSignInNext(request("en"))).toBe("/en");
  });
});
