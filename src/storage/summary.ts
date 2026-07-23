import type { CollectorName, FlightEvent, Snapshot } from "../schema.js";

interface NumericSummary {
  minimum: number;
  maximum: number;
  average: number;
}

export interface Summary {
  schemaVersion: string;
  sessionId: string;
  startTime: string;
  endTime: string;
  durationMs: number;
  snapshotCount: number;
  enabledCollectors: CollectorName[];
  collectorErrorCount: number;
  webhook: {
    attempts: number;
    successes: number;
    failures: number;
  };
  cpuUsagePercent: NumericSummary | null;
  minimumAvailableMemoryBytes: number | null;
  maximumMemoryUsageBytes: number | null;
  lowestAvailableDiskBytes: Record<string, number>;
  peakProcessCount: number | null;
  gracefulShutdown: boolean;
}

function numericSummary(values: number[]): NumericSummary | null {
  if (values.length === 0) return null;
  return {
    minimum: Math.min(...values),
    maximum: Math.max(...values),
    average: values.reduce((sum, value) => sum + value, 0) / values.length,
  };
}

export function buildSummary(
  sessionId: string,
  startTime: string,
  enabledCollectors: CollectorName[],
  snapshots: Snapshot[],
  events: FlightEvent[],
  endTime = new Date().toISOString(),
): Summary {
  const cpu = snapshots.flatMap((snapshot) => {
    const value = (
      snapshot.collectors.cpu?.aggregate as Record<string, unknown>
    )?.usagePercent;
    return typeof value === "number" ? [value] : [];
  });
  const freeMemory = snapshots.flatMap((snapshot) => {
    const value = snapshot.collectors.memory?.freeBytes;
    return typeof value === "number" ? [value] : [];
  });
  const usedMemory = snapshots.flatMap((snapshot) => {
    const value = snapshot.collectors.memory?.usedBytes;
    return typeof value === "number" ? [value] : [];
  });
  const disk: Record<string, number> = {};
  for (const snapshot of snapshots) {
    const filesystems = snapshot.collectors.disk?.filesystems;
    if (!Array.isArray(filesystems)) continue;
    for (const item of filesystems) {
      const row = item as Record<string, unknown>;
      if (
        typeof row.mountPoint === "string" &&
        typeof row.freeBytes === "number"
      ) {
        disk[row.mountPoint] = Math.min(
          disk[row.mountPoint] ?? Number.POSITIVE_INFINITY,
          row.freeBytes,
        );
      }
    }
  }
  const processCounts = snapshots.flatMap((snapshot) => {
    const value = snapshot.collectors.processes?.processes;
    return Array.isArray(value) ? [value.length] : [];
  });
  const count = (type: string): number =>
    events.filter((event) => event.type === type).length;
  return {
    schemaVersion: "1.0",
    sessionId,
    startTime,
    endTime,
    durationMs: Math.max(0, Date.parse(endTime) - Date.parse(startTime)),
    snapshotCount: snapshots.length,
    enabledCollectors,
    collectorErrorCount: snapshots.reduce(
      (sum, snapshot) => sum + snapshot.errors.length,
      0,
    ),
    webhook: {
      attempts: count("webhook_delivery_attempted"),
      successes: count("webhook_delivery_succeeded"),
      failures: count("webhook_delivery_failed"),
    },
    cpuUsagePercent: numericSummary(cpu),
    minimumAvailableMemoryBytes:
      freeMemory.length > 0 ? Math.min(...freeMemory) : null,
    maximumMemoryUsageBytes:
      usedMemory.length > 0 ? Math.max(...usedMemory) : null,
    lowestAvailableDiskBytes: disk,
    peakProcessCount:
      processCounts.length > 0 ? Math.max(...processCounts) : null,
    gracefulShutdown:
      events.some((event) => event.type === "monitoring_stopped") &&
      !events.some((event) => event.type === "monitoring_failed"),
  };
}
