import type { FlightEvent, Snapshot, WorkflowIdentity } from "../schema.js";
import { SCHEMA_VERSION } from "../schema.js";

export interface WebhookPayload {
  schemaVersion: string;
  sessionId: string;
  workflow: WorkflowIdentity;
  sentAt: string;
  sequenceRange: {
    snapshots: { first: number; last: number } | null;
    events: { first: number; last: number } | null;
  };
  snapshots: Snapshot[];
  events: FlightEvent[];
}

export function createBatch(
  sessionId: string,
  workflow: WorkflowIdentity,
  snapshots: Snapshot[],
  events: FlightEvent[],
  acknowledgedSnapshot: number,
  acknowledgedEvent: number,
  maxItems = 100,
  maxBytes = 512 * 1024,
): WebhookPayload | null {
  const pendingSnapshots = snapshots.filter(
    (snapshot) => snapshot.sequence > acknowledgedSnapshot,
  );
  const pendingEvents = events.filter(
    (event) => event.sequence > acknowledgedEvent,
  );
  const selectedSnapshots: Snapshot[] = [];
  const selectedEvents: FlightEvent[] = [];
  let size = 512;
  for (const item of [...pendingSnapshots, ...pendingEvents]) {
    if (selectedSnapshots.length + selectedEvents.length >= maxItems) break;
    const itemSize = Buffer.byteLength(JSON.stringify(item), "utf8");
    if (
      size + itemSize > maxBytes &&
      selectedSnapshots.length + selectedEvents.length > 0
    ) {
      break;
    }
    size += itemSize;
    if ("collectors" in item) selectedSnapshots.push(item);
    else selectedEvents.push(item);
  }
  if (selectedSnapshots.length === 0 && selectedEvents.length === 0)
    return null;
  const range = <T extends { sequence: number }>(
    items: T[],
  ): { first: number; last: number } | null =>
    items.length
      ? {
          first: items[0]!.sequence,
          last: items[items.length - 1]!.sequence,
        }
      : null;
  return {
    schemaVersion: SCHEMA_VERSION,
    sessionId,
    workflow,
    sentAt: new Date().toISOString(),
    sequenceRange: {
      snapshots: range(selectedSnapshots),
      events: range(selectedEvents),
    },
    snapshots: selectedSnapshots,
    events: selectedEvents,
  };
}
