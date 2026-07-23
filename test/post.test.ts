import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import type { ArtifactUploader } from "../src/post.js";
import { runPost } from "../src/post.js";
import { stateKeys } from "../src/main.js";

describe("post action", () => {
  it("finalizes and invokes the artifact client with all diagnostic files", async () => {
    const directory = await mkdtemp(join(tmpdir(), "rfr-post-"));
    await mkdir(directory, { recursive: true });
    await writeFile(
      join(directory, "manifest.json"),
      JSON.stringify({
        schemaVersion: "1.0",
        actionVersion: "1.0.0",
        sessionId: "session",
        startTime: "2026-01-01T00:00:00.000Z",
        workflow: {},
        enabledCollectors: ["cpu"],
        configuration: {},
        operatingSystem: {},
        actionRuntimeVersion: "v24",
      }),
    );
    await writeFile(join(directory, "snapshots.jsonl"), "");
    await writeFile(join(directory, "events.jsonl"), "");
    const uploadArtifact = vi.fn(async () => ({}));
    const uploader: ArtifactUploader = { uploadArtifact };
    const states: Record<string, string> = {
      [stateKeys.directory]: directory,
      [stateKeys.artifact]: "diagnostics",
      [stateKeys.retention]: "7",
    };
    await runPost(uploader, (name) => states[name] ?? "");
    expect(uploadArtifact).toHaveBeenCalledOnce();
    expect(uploadArtifact).toHaveBeenCalledWith(
      "diagnostics",
      [
        join(directory, "manifest.json"),
        join(directory, "snapshots.jsonl"),
        join(directory, "events.jsonl"),
        join(directory, "summary.json"),
      ],
      directory,
      { retentionDays: 7 },
    );
  });
});
