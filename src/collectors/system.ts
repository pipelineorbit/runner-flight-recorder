import {
  arch,
  hostname,
  loadavg,
  platform,
  release,
  type,
  uptime,
  version,
} from "node:os";
import type { Collector, CollectorResult } from "./types.js";
import type { WorkflowIdentity } from "../schema.js";

export function workflowIdentity(): WorkflowIdentity {
  const values: Record<keyof WorkflowIdentity, string | undefined> = {
    repository: process.env.GITHUB_REPOSITORY,
    workflow: process.env.GITHUB_WORKFLOW,
    job: process.env.GITHUB_JOB,
    runId: process.env.GITHUB_RUN_ID,
    runAttempt: process.env.GITHUB_RUN_ATTEMPT,
    sha: process.env.GITHUB_SHA,
    runnerName: process.env.RUNNER_NAME,
    runnerEnvironment: process.env.RUNNER_ENVIRONMENT,
  };
  return Object.fromEntries(
    Object.entries(values).filter((entry): entry is [string, string] =>
      Boolean(entry[1]),
    ),
  );
}

export class SystemCollector implements Collector {
  readonly name = "system";

  async collect(): Promise<CollectorResult> {
    return {
      data: {
        timestamp: new Date().toISOString(),
        hostname: hostname(),
        operatingSystem: type(),
        operatingSystemVersion: version(),
        release: release(),
        platform: platform(),
        architecture: arch(),
        uptimeSeconds: uptime(),
        nodeVersion: process.version,
        workflow: workflowIdentity(),
        loadAverages: process.platform === "win32" ? null : loadavg(),
      },
    };
  }
}
