import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { JsonlWriter, readJsonl } from "../src/storage/jsonl-writer.js";
import { buildSummary } from "../src/storage/summary.js";
import type { FlightEvent, Snapshot } from "../src/schema.js";

describe("storage", () => {
  it("serializes complete JSONL records in append order", async () => {
    const directory = await mkdtemp(join(tmpdir(), "rfr-jsonl-"));
    const writer = new JsonlWriter(join(directory, "records.jsonl"));
    await writer.initialize();
    await Promise.all([
      writer.append({ sequence: 1 }),
      writer.append({ sequence: 2 }),
    ]);
    await writer.flush();
    expect(await readJsonl(writer.path)).toEqual([
      { sequence: 1 },
      { sequence: 2 },
    ]);
    expect((await readFile(writer.path, "utf8")).endsWith("\n")).toBe(true);
  });

  it("aggregates summary extrema and lifecycle status", () => {
    const snapshots: Snapshot[] = [
      {
        schemaVersion: "1.0",
        sessionId: "session",
        sequence: 1,
        timestamp: "2026-01-01T00:00:01.000Z",
        durationMs: 1,
        collectors: {
          cpu: { aggregate: { usagePercent: 25 } },
          memory: { freeBytes: 100, usedBytes: 900 },
          disk: { filesystems: [{ mountPoint: "/", freeBytes: 50 }] },
          processes: { processes: [{}, {}] },
        },
        errors: [{ collector: "disk", message: "partial" }],
      },
    ];
    const events: FlightEvent[] = [
      {
        schemaVersion: "1.0",
        sessionId: "session",
        sequence: 1,
        timestamp: "2026-01-01T00:00:02.000Z",
        type: "monitoring_stopped",
      },
    ];
    const summary = buildSummary(
      "session",
      "2026-01-01T00:00:00.000Z",
      ["cpu"],
      snapshots,
      events,
      "2026-01-01T00:00:03.000Z",
    );
    expect(summary).toMatchObject({
      snapshotCount: 1,
      collectorErrorCount: 1,
      minimumAvailableMemoryBytes: 100,
      maximumMemoryUsageBytes: 900,
      lowestAvailableDiskBytes: { "/": 50 },
      peakProcessCount: 2,
      gracefulShutdown: true,
    });
    expect(summary.cpuUsagePercent?.average).toBe(25);
  });
});
