import * as core from "@actions/core";
import { parseConfig } from "./config.js";
import { createCollectors, safeCollect } from "./collectors/index.js";
import { workflowIdentity } from "./collectors/system.js";
import { createShutdownController } from "./lifecycle.js";
import {
  SCHEMA_VERSION,
  type FlightEvent,
  type Snapshot,
  type StructuredWarning,
} from "./schema.js";
import { SessionStorage } from "./storage/session.js";
import { WebhookDelivery } from "./webhook/delivery.js";

const STATE_DIRECTORY = "session-directory";
const STATE_ARTIFACT = "artifact-name";
const STATE_RETENTION = "retention-days";

export function isCollectorError(item: StructuredWarning): boolean {
  return item.code === "COLLECTOR_ERROR";
}

export async function runMain(): Promise<void> {
  const config = parseConfig();
  const session = new SessionStorage(config.outputParent);
  await session.initialize(config);

  core.saveState(STATE_DIRECTORY, session.directory);
  core.saveState(STATE_ARTIFACT, config.artifactName);
  core.saveState(STATE_RETENTION, String(config.retentionDays ?? ""));
  core.setOutput("session-id", session.sessionId);
  core.setOutput("output-directory", session.directory);

  const snapshots: Snapshot[] = [];
  const events: FlightEvent[] = [];
  const recordEvent = async (
    type: string,
    details?: Record<string, unknown>,
  ): Promise<void> => {
    events.push(await session.appendEvent(type, details));
  };
  await recordEvent("session_started", {
    enabledCollectors: config.collectors,
  });
  core.info(`Runner Flight Recorder session ${session.sessionId} started`);
  core.info(`Diagnostics directory: ${session.directory}`);

  const collectors = createCollectors(config);
  const shutdown = createShutdownController();
  const webhook = config.webhook
    ? new WebhookDelivery(
        config.webhook,
        session,
        workflowIdentity(),
        snapshots,
        events,
        config.failOnWebhookError,
      )
    : undefined;
  let sequence = 0;
  let monitoringError: Error | undefined;

  try {
    while (!shutdown.stopping) {
      const started = performance.now();
      const results = await Promise.all(
        collectors.map(async (collector) => ({
          collector,
          result: await safeCollect(collector),
        })),
      );
      const errors = results.flatMap(({ result }) => result.warnings ?? []);
      const collectorErrors = errors.filter(isCollectorError);
      const snapshot: Snapshot = {
        schemaVersion: SCHEMA_VERSION,
        sessionId: session.sessionId,
        sequence: ++sequence,
        timestamp: new Date().toISOString(),
        durationMs: Math.round(performance.now() - started),
        collectors: Object.fromEntries(
          results.map(({ collector, result }) => [collector.name, result.data]),
        ),
        errors,
      };
      await session.appendSnapshot(snapshot);
      snapshots.push(snapshot);
      for (const item of errors) {
        await recordEvent("collector_warning", {
          collector: item.collector,
          code: item.code ?? "WARNING",
          message: item.message,
        });
        if (isCollectorError(item)) {
          core.warning(`${item.collector}: ${item.message}`);
        }
      }
      if (config.verbose) {
        core.info(
          `Captured snapshot ${snapshot.sequence} in ${snapshot.durationMs} ms (${errors.length} warning(s))`,
        );
      }
      if (config.failOnCollectorError && collectorErrors.length > 0) {
        throw new Error(`Snapshot ${snapshot.sequence} had collector errors`);
      }
      if (webhook?.getFailure()) throw webhook.getFailure();
      webhook?.start();
      await shutdown.wait(config.intervalMs);
    }
  } catch (error) {
    monitoringError = error instanceof Error ? error : new Error(String(error));
    await recordEvent("monitoring_failed", {
      message: monitoringError.message,
    });
  } finally {
    if (shutdown.signal) {
      await recordEvent("shutdown_signal_received", {
        signal: shutdown.signal,
      });
    }
    shutdown.dispose();
    try {
      await webhook?.flush();
    } catch (error) {
      monitoringError ??=
        error instanceof Error ? error : new Error(String(error));
      core.warning(monitoringError.message);
    }
    await recordEvent("monitoring_stopped", {
      graceful: monitoringError === undefined,
      snapshots: sequence,
    });
    await session.finalize();
    core.info(`Runner Flight Recorder stopped after ${sequence} snapshot(s)`);
  }
  if (monitoringError) throw monitoringError;
}

export const stateKeys = {
  directory: STATE_DIRECTORY,
  artifact: STATE_ARTIFACT,
  retention: STATE_RETENTION,
};
