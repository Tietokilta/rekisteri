import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RefillingTokenBucket } from "#lib/server/auth/rate-limit.js";

const MINUTE = 60 * 1000;

describe("RefillingTokenBucket", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-01-01T12:00:00Z"));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("allows up to max, then refuses", () => {
    const bucket = new RefillingTokenBucket<string>(2, 60);
    expect(bucket.consume("a", 1)).toBe(true);
    expect(bucket.consume("a", 1)).toBe(true);
    expect(bucket.consume("a", 1)).toBe(false);
  });

  it("refills one token per interval", () => {
    const bucket = new RefillingTokenBucket<string>(1, 60);
    bucket.consume("a", 1);
    vi.advanceTimersByTime(MINUTE);
    expect(bucket.consume("a", 1)).toBe(true);
  });

  it("refills on schedule even when refused attempts keep coming", () => {
    const bucket = new RefillingTokenBucket<string>(1, 60);
    bucket.consume("a", 1);
    // A refused attempt every 40 s must not push the next token further away
    vi.advanceTimersByTime(40 * 1000);
    expect(bucket.consume("a", 1)).toBe(false);
    vi.advanceTimersByTime(20 * 1000);
    expect(bucket.consume("a", 1)).toBe(true);
  });

  it("doesn't bank tokens past max while idle", () => {
    const bucket = new RefillingTokenBucket<string>(2, 60);
    bucket.consume("a", 1);
    vi.advanceTimersByTime(10 * MINUTE);
    expect(bucket.consume("a", 1)).toBe(true);
    expect(bucket.consume("a", 1)).toBe(true);
    expect(bucket.consume("a", 1)).toBe(false);
  });

  it("keeps keys separate", () => {
    const bucket = new RefillingTokenBucket<string>(1, 60);
    bucket.consume("a", 1);
    expect(bucket.consume("b", 1)).toBe(true);
  });
});
