import * as core from "@actions/core";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { CollectorName } from "./schema.js";
import { isSensitiveName } from "./security/redaction.js";

export const COLLECTOR_NAMES: CollectorName[] = [
  "system",
  "cpu",
  "memory",
  "disk",
  "network",
  "processes",
];

export interface Config {
  collectors: CollectorName[];
  intervalMs: number;
  artifactName: string;
  retentionDays?: number;
  outputParent: string;
  webhook?: {
    url: string;
    token?: string;
    headers: Record<string, string>;
    intervalMs: number;
    timeoutMs: number;
    maxRetries: number;
  };
  includeProcessCommandLine: boolean;
  includeActiveConnections: boolean;
  failOnCollectorError: boolean;
  failOnWebhookError: boolean;
  verbose: boolean;
}

export type InputReader = (name: string) => string;

function integer(
  name: string,
  raw: string,
  defaultValue: number,
  minimum: number,
  maximum: number,
): number {
  const value = raw === "" ? defaultValue : Number(raw);
  if (!Number.isInteger(value) || value < minimum || value > maximum) {
    throw new Error(
      `${name} must be an integer between ${minimum} and ${maximum}`,
    );
  }
  return value;
}

function boolean(name: string, raw: string): boolean {
  if (raw === "" || raw === "false") return false;
  if (raw === "true") return true;
  throw new Error(`${name} must be true or false`);
}

export function parseConfig(
  getInput: InputReader = (name) =>
    core.getInput(name, { trimWhitespace: true }),
  setSecret: (value: string) => void = core.setSecret,
): Config {
  const selected = (getInput("collectors") || COLLECTOR_NAMES.join(","))
    .split(",")
    .map((name) => name.trim().toLowerCase())
    .filter(Boolean);
  const unknown = selected.filter(
    (name) => !COLLECTOR_NAMES.includes(name as CollectorName),
  );
  if (unknown.length > 0) {
    throw new Error(
      `Unknown collector(s): ${unknown.join(", ")}. Supported collectors: ${COLLECTOR_NAMES.join(", ")}`,
    );
  }
  const collectors = [...new Set(selected)] as CollectorName[];
  if (collectors.length === 0)
    throw new Error("At least one collector must be enabled");

  const runLabel =
    process.env.GITHUB_JOB || process.env.GITHUB_RUN_ID || "diagnostics";
  const retentionRaw = getInput("retention-days");
  const webhookUrl = getInput("webhook-url");
  const token = getInput("webhook-token");
  const headersRaw = getInput("webhook-headers") || "{}";
  let headers: Record<string, string>;
  try {
    const parsed: unknown = JSON.parse(headersRaw);
    if (!parsed || Array.isArray(parsed) || typeof parsed !== "object")
      throw new Error();
    headers = Object.fromEntries(
      Object.entries(parsed).map(([key, value]) => {
        if (typeof value !== "string") {
          throw new Error(`webhook-headers value for ${key} must be a string`);
        }
        if (/^(host|content-length)$/i.test(key)) {
          throw new Error(`webhook-headers cannot override ${key}`);
        }
        return [key, value];
      }),
    );
  } catch (error) {
    if (error instanceof Error && error.message) throw error;
    throw new Error(
      "webhook-headers must be a JSON object with string values",
      {
        cause: error,
      },
    );
  }
  if (token) setSecret(token);
  for (const [key, value] of Object.entries(headers)) {
    if (value) setSecret(value);
    if (isSensitiveName(key) && value) setSecret(value);
  }
  if (webhookUrl) {
    const parsed = new URL(webhookUrl);
    if (
      parsed.protocol !== "https:" &&
      parsed.hostname !== "localhost" &&
      parsed.hostname !== "127.0.0.1"
    ) {
      throw new Error(
        "webhook-url must use HTTPS (HTTP is allowed only for localhost)",
      );
    }
  }

  return {
    collectors,
    intervalMs:
      integer("interval-seconds", getInput("interval-seconds"), 15, 5, 3600) *
      1000,
    artifactName:
      getInput("artifact-name") || `runner-flight-recorder-${runLabel}`,
    ...(retentionRaw
      ? { retentionDays: integer("retention-days", retentionRaw, 0, 1, 90) }
      : {}),
    outputParent:
      getInput("output-directory") || join(tmpdir(), "runner-flight-recorder"),
    ...(webhookUrl
      ? {
          webhook: {
            url: webhookUrl,
            ...(token ? { token } : {}),
            headers,
            intervalMs:
              integer(
                "webhook-interval-seconds",
                getInput("webhook-interval-seconds"),
                60,
                5,
                86400,
              ) * 1000,
            timeoutMs:
              integer(
                "webhook-timeout-seconds",
                getInput("webhook-timeout-seconds"),
                10,
                1,
                300,
              ) * 1000,
            maxRetries: integer(
              "webhook-max-retries",
              getInput("webhook-max-retries"),
              3,
              0,
              10,
            ),
          },
        }
      : {}),
    includeProcessCommandLine: boolean(
      "include-process-command-line",
      getInput("include-process-command-line"),
    ),
    includeActiveConnections: boolean(
      "include-active-connections",
      getInput("include-active-connections"),
    ),
    failOnCollectorError: boolean(
      "fail-on-collector-error",
      getInput("fail-on-collector-error"),
    ),
    failOnWebhookError: boolean(
      "fail-on-webhook-error",
      getInput("fail-on-webhook-error"),
    ),
    verbose: boolean("verbose", getInput("verbose")),
  };
}

export function sanitizedConfig(config: Config): Record<string, unknown> {
  return {
    intervalSeconds: config.intervalMs / 1000,
    artifactName: config.artifactName,
    retentionDays: config.retentionDays ?? null,
    outputDirectory: config.outputParent,
    webhookEnabled: Boolean(config.webhook),
    webhookIntervalSeconds: config.webhook?.intervalMs
      ? config.webhook.intervalMs / 1000
      : null,
    includeProcessCommandLine: config.includeProcessCommandLine,
    includeActiveConnections: config.includeActiveConnections,
    failOnCollectorError: config.failOnCollectorError,
    failOnWebhookError: config.failOnWebhookError,
    verbose: config.verbose,
  };
}
