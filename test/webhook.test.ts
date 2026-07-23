import { describe, expect, it, vi } from "vitest";
import type { Config } from "../src/config.js";
import type { FlightEvent, Snapshot } from "../src/schema.js";
import { createBatch } from "../src/webhook/batching.js";
import { deliverWebhook } from "../src/webhook/client.js";

const snapshot = (sequence: number): Snapshot => ({
  schemaVersion: "1.0",
  sessionId: "session",
  sequence,
  timestamp: "2026-01-01T00:00:00.000Z",
  durationMs: 1,
  collectors: {},
  errors: [],
});

const event = (sequence: number): FlightEvent => ({
  schemaVersion: "1.0",
  sessionId: "session",
  sequence,
  timestamp: "2026-01-01T00:00:00.000Z",
  type: "test",
});

const webhook: NonNullable<Config["webhook"]> = {
  url: "https://example.test/ingest",
  token: "secret",
  headers: {},
  intervalMs: 5000,
  timeoutMs: 1000,
  maxRetries: 2,
};

describe("webhook delivery", () => {
  it("batches only unacknowledged records with sequence ranges", () => {
    const batch = createBatch(
      "session",
      { runId: "1" },
      [snapshot(1), snapshot(2)],
      [event(1), event(2)],
      1,
      1,
    );
    expect(batch?.snapshots.map((item) => item.sequence)).toEqual([2]);
    expect(batch?.events.map((item) => item.sequence)).toEqual([2]);
    expect(batch?.sequenceRange).toEqual({
      snapshots: { first: 2, last: 2 },
      events: { first: 2, last: 2 },
    });
  });

  it("retries transient failures with bounded exponential backoff", async () => {
    const request = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response("", { status: 503 }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }));
    const wait = vi.fn(async () => undefined);
    const result = await deliverWebhook(
      webhook,
      createBatch("session", {}, [snapshot(1)], [], 0, 0)!,
      request,
      wait,
      () => 0.5,
    );
    expect(result).toEqual({ ok: true, attempts: 2, status: 204 });
    expect(wait).toHaveBeenCalledWith(500);
    expect(request).toHaveBeenCalledTimes(2);
    expect(request.mock.calls[0]?.[1]?.headers).toMatchObject({
      authorization: "Bearer " + webhook.token,
    });
  });

  it("does not retry permanent client errors", async () => {
    const request = vi
      .fn<typeof fetch>()
      .mockResolvedValue(new Response("", { status: 400 }));
    const result = await deliverWebhook(
      webhook,
      createBatch("session", {}, [snapshot(1)], [], 0, 0)!,
      request,
      vi.fn(async () => undefined),
    );
    expect(result.ok).toBe(false);
    expect(request).toHaveBeenCalledOnce();
  });

  it("aborts requests at the configured timeout", async () => {
    vi.useFakeTimers();
    const request = vi.fn<typeof fetch>((_url, init) => {
      return new Promise((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () =>
          reject(new DOMException("aborted", "AbortError")),
        );
      });
    });
    const promise = deliverWebhook(
      { ...webhook, maxRetries: 0 },
      createBatch("session", {}, [snapshot(1)], [], 0, 0)!,
      request,
    );
    await vi.advanceTimersByTimeAsync(1000);
    await expect(promise).resolves.toMatchObject({
      ok: false,
      error: "Request timed out",
    });
    vi.useRealTimers();
  });
});
