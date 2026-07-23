import { randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { arch, platform, release, type, version } from "node:os";
import type { Config } from "../config.js";
import { sanitizedConfig } from "../config.js";
import {
  ACTION_VERSION,
  SCHEMA_VERSION,
  type FlightEvent,
  type Manifest,
  type Snapshot,
} from "../schema.js";
import { workflowIdentity } from "../collectors/system.js";
import { JsonlWriter, readJsonl } from "./jsonl-writer.js";
import { buildSummary } from "./summary.js";

export class SessionStorage {
  readonly sessionId: string;
  readonly directory: string;
  readonly startTime: string;
  readonly snapshots: JsonlWriter;
  readonly events: JsonlWriter;
  private eventSequence = 0;

  constructor(
    outputParent: string,
    sessionId = randomUUID(),
    startTime = new Date().toISOString(),
  ) {
    this.sessionId = sessionId;
    this.directory = join(outputParent, sessionId);
    this.startTime = startTime;
    this.snapshots = new JsonlWriter(join(this.directory, "snapshots.jsonl"));
    this.events = new JsonlWriter(join(this.directory, "events.jsonl"));
  }

  async initialize(config: Config): Promise<Manifest> {
    await mkdir(this.directory, { recursive: true });
    await Promise.all([this.snapshots.initialize(), this.events.initialize()]);
    const manifest: Manifest = {
      schemaVersion: SCHEMA_VERSION,
      actionVersion: ACTION_VERSION,
      sessionId: this.sessionId,
      startTime: this.startTime,
      workflow: workflowIdentity(),
      enabledCollectors: config.collectors,
      configuration: sanitizedConfig(config),
      operatingSystem: {
        type: type(),
        version: version(),
        release: release(),
        platform: platform(),
        architecture: arch(),
      },
      actionRuntimeVersion: process.version,
    };
    await writeFile(
      join(this.directory, "manifest.json"),
      `${JSON.stringify(manifest, null, 2)}\n`,
      "utf8",
    );
    return manifest;
  }

  appendSnapshot(snapshot: Snapshot): Promise<void> {
    return this.snapshots.append(snapshot);
  }

  appendEvent(
    type: string,
    details?: Record<string, unknown>,
  ): Promise<FlightEvent> {
    const event: FlightEvent = {
      schemaVersion: SCHEMA_VERSION,
      sessionId: this.sessionId,
      sequence: ++this.eventSequence,
      timestamp: new Date().toISOString(),
      type,
      ...(details ? { details } : {}),
    };
    return this.events.append(event).then(() => event);
  }

  async flush(): Promise<void> {
    await Promise.all([this.snapshots.flush(), this.events.flush()]);
  }

  async finalize(): Promise<void> {
    await this.flush();
    const manifest = JSON.parse(
      await readFile(join(this.directory, "manifest.json"), "utf8"),
    ) as Manifest;
    const [snapshots, events] = await Promise.all([
      readJsonl<Snapshot>(this.snapshots.path),
      readJsonl<FlightEvent>(this.events.path),
    ]);
    const summary = buildSummary(
      this.sessionId,
      manifest.startTime,
      manifest.enabledCollectors,
      snapshots,
      events,
    );
    await writeFile(
      join(this.directory, "summary.json"),
      `${JSON.stringify(summary, null, 2)}\n`,
      "utf8",
    );
  }
}
