import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  ScanQueue,
  type QueuedScan,
} from "../../src/routes/[locale=locale]/(app)/admin/meetings/[id]/scan-queue.svelte";

// Mirrors RETRY_MS and SEND_TIMEOUT_MS in scan-queue.svelte.ts
const RETRY_MS = 5000;
const SEND_TIMEOUT_MS = 8000;

/** In-memory stand-in for one browser profile's localStorage, shared by every tab (queue) in a test. */
class MemoryStorage {
  items = new Map<string, string>();
  failWrites = false;
  getItem(key: string) {
    return this.items.get(key) ?? null;
  }
  setItem(key: string, value: string) {
    if (this.failWrites) throw new DOMException("Storage full", "QuotaExceededError");
    this.items.set(key, value);
  }
  removeItem(key: string) {
    this.items.delete(key);
  }
}

const never = () => new Promise<never>(() => {});

describe("ScanQueue", () => {
  let storage: MemoryStorage;
  let ownerId: string;
  let queues: ScanQueue<string>[];
  const key = () => `meeting-scan-queue:${ownerId}`;
  const stored = (): QueuedScan[] => JSON.parse(storage.getItem(key()) ?? "[]");
  const scan = (direction: "in" | "out" = "in"): QueuedScan => ({
    meetingId: "meeting",
    eventId: crypto.randomUUID(),
    token: crypto.randomUUID(),
    direction,
  });
  const queue = (send: (scan: QueuedScan) => Promise<string>, onFailed = vi.fn()) => {
    const created = new ScanQueue(send, onFailed, ownerId);
    queues.push(created);
    return created;
  };

  beforeEach(() => {
    vi.useFakeTimers();
    storage = new MemoryStorage();
    vi.stubGlobal("localStorage", storage);
    // navigator.locks is Node's own Web Locks API; a fresh owner keeps each test's locks apart
    ownerId = crypto.randomUUID();
    queues = [];
  });

  afterEach(() => {
    for (const created of queues) created.dispose();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("times out a stalled send, retries it and acknowledges it once", async () => {
    const queued = scan();
    storage.setItem(key(), JSON.stringify([queued]));
    const send = vi.fn<(scan: QueuedScan) => Promise<string>>().mockImplementationOnce(never).mockResolvedValue("ok");
    const onFailed = vi.fn();

    queue(send, onFailed).restore();
    await vi.advanceTimersByTimeAsync(SEND_TIMEOUT_MS + RETRY_MS - 1);
    expect(send).toHaveBeenCalledTimes(1);
    expect(stored()).toEqual([queued]);

    await vi.advanceTimersByTimeAsync(1);
    expect(send.mock.calls).toEqual([[queued], [queued]]);
    expect(storage.getItem(key())).toBeNull();
    expect(onFailed).not.toHaveBeenCalled();
  });

  it("stores a scan before sending it, so a reloaded page resends it with the same event id", async () => {
    const queued = scan();
    const first = queue(never);
    await first.add(queued, false);
    expect(stored()).toEqual([queued]);
    const stalled = first.send(queued).catch((cause: unknown) => cause);

    // Reload: the old page goes away mid-request and a new one restores the queue
    first.dispose();
    const send = vi.fn<(scan: QueuedScan) => Promise<string>>().mockResolvedValue("ok");
    queue(send).restore();
    await vi.advanceTimersByTimeAsync(SEND_TIMEOUT_MS);

    expect(await stalled).toEqual(new Error("Timed out"));
    expect(send.mock.calls).toEqual([[queued]]);
    expect(storage.getItem(key())).toBeNull();
  });

  it("keeps scans queued by two tabs and sends both", async () => {
    const scans = [scan(), scan()];
    const send = vi.fn<(scan: QueuedScan) => Promise<string>>().mockResolvedValue("ok");
    const tabs = [queue(send), queue(send)];

    await Promise.all(tabs.map((tab, index) => tab.add(scans[index] as QueuedScan, false)));
    expect(stored()).toEqual(expect.arrayContaining(scans));
    expect(stored()).toHaveLength(2);

    await tabs[0]?.flush();
    expect(send.mock.calls.map(([sent]) => sent)).toEqual(expect.arrayContaining(scans));
    expect(send).toHaveBeenCalledTimes(2);
    expect(storage.getItem(key())).toBeNull();
  });

  it("keeps a scan in memory when storage writes fail and sends it later", async () => {
    storage.failWrites = true;
    const queued = scan();
    const send = vi.fn<(scan: QueuedScan) => Promise<string>>().mockResolvedValue("ok");
    const scans = queue(send);

    await scans.add(queued, false);
    expect(scans.pending).toEqual([queued]);

    await scans.flush();
    expect(send.mock.calls).toEqual([[queued]]);
    expect(scans.pending).toEqual([]);
  });

  it.for([
    { status: 409, kept: false },
    { status: 403, kept: true },
    { status: 503, kept: true },
  ])("after a $status response, keeps the scan: $kept", async ({ status, kept }) => {
    const queued = scan();
    storage.setItem(key(), JSON.stringify([queued]));
    const send = vi
      .fn<(scan: QueuedScan) => Promise<string>>()
      .mockRejectedValueOnce({ status })
      .mockResolvedValue("ok");
    const onFailed = vi.fn();

    await queue(send, onFailed).flush();

    expect(stored()).toEqual(kept ? [queued] : []);
    expect(onFailed).toHaveBeenCalledTimes(kept ? 0 : 1);
    await vi.advanceTimersByTimeAsync(RETRY_MS);
    expect(send).toHaveBeenCalledTimes(kept ? 2 : 1);
    expect(storage.getItem(key())).toBeNull();
  });
});
