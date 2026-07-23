import * as core from "@actions/core";
import { DefaultArtifactClient } from "@actions/artifact";
import { appendFile, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { FlightEvent, Manifest, Snapshot } from "./schema.js";
import { SCHEMA_VERSION } from "./schema.js";
import { readJsonl } from "./storage/jsonl-writer.js";
import { buildSummary } from "./storage/summary.js";
import { stateKeys } from "./main.js";

export interface ArtifactUploader {
  uploadArtifact(
    name: string,
    files: string[],
    rootDirectory: string,
    options?: { retentionDays?: number },
  ): Promise<unknown>;
}

async function appendPostEvent(
  directory: string,
  sessionId: string,
  type: string,
  details?: Record<string, unknown>,
): Promise<FlightEvent> {
  const path = join(directory, "events.jsonl");
  const current = await readJsonl<FlightEvent>(path);
  const event: FlightEvent = {
    schemaVersion: SCHEMA_VERSION,
    sessionId,
    sequence: (current.at(-1)?.sequence ?? 0) + 1,
    timestamp: new Date().toISOString(),
    type,
    ...(details ? { details } : {}),
  };
  await appendFile(path, `${JSON.stringify(event)}\n`, "utf8");
  return event;
}

export async function runPost(
  uploader: ArtifactUploader = new DefaultArtifactClient(),
  getState: (name: string) => string = core.getState,
): Promise<void> {
  const directory = getState(stateKeys.directory);
  if (!directory) {
    core.warning(
      "No Runner Flight Recorder session was registered; skipping upload",
    );
    return;
  }
  const artifactName =
    getState(stateKeys.artifact) || "runner-flight-recorder-diagnostics";
  const retention = getState(stateKeys.retention);
  const manifest = JSON.parse(
    await readFile(join(directory, "manifest.json"), "utf8"),
  ) as Manifest;
  await appendPostEvent(
    directory,
    manifest.sessionId,
    "artifact_upload_attempted",
    {
      artifactName,
    },
  );
  const [snapshots, events] = await Promise.all([
    readJsonl<Snapshot>(join(directory, "snapshots.jsonl")),
    readJsonl<FlightEvent>(join(directory, "events.jsonl")),
  ]);
  await writeFile(
    join(directory, "summary.json"),
    `${JSON.stringify(
      buildSummary(
        manifest.sessionId,
        manifest.startTime,
        manifest.enabledCollectors,
        snapshots,
        events,
      ),
      null,
      2,
    )}\n`,
    "utf8",
  );
  const files = [
    "manifest.json",
    "snapshots.jsonl",
    "events.jsonl",
    "summary.json",
  ].map((name) => join(directory, name));
  await uploader.uploadArtifact(artifactName, files, directory, {
    ...(retention ? { retentionDays: Number(retention) } : {}),
  });
  await appendPostEvent(
    directory,
    manifest.sessionId,
    "artifact_upload_completed",
    {
      artifactName,
    },
  );
  core.info(`Uploaded runner diagnostics artifact: ${artifactName}`);
}
