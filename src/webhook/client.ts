import type { Config } from "../config.js";
import type { WebhookPayload } from "./batching.js";

type WebhookConfig = NonNullable<Config["webhook"]>;
export type FetchFunction = typeof fetch;

export interface DeliveryResult {
  ok: boolean;
  attempts: number;
  status?: number;
  error?: string;
}

const sleep = (milliseconds: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, milliseconds));

export async function deliverWebhook(
  config: WebhookConfig,
  payload: WebhookPayload,
  fetchFunction: FetchFunction = fetch,
  wait: (milliseconds: number) => Promise<void> = sleep,
  random: () => number = Math.random,
): Promise<DeliveryResult> {
  let lastStatus: number | undefined;
  let lastError: string | undefined;
  for (let attempt = 0; attempt <= config.maxRetries; attempt++) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), config.timeoutMs);
    try {
      const response = await fetchFunction(config.url, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "user-agent": "runner-flight-recorder/1.0",
          ...config.headers,
          ...(config.token ? { authorization: "Bearer " + config.token } : {}),
        },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });
      lastStatus = response.status;
      if (response.ok) {
        return { ok: true, attempts: attempt + 1, status: response.status };
      }
      lastError = `HTTP ${response.status}`;
      if (
        response.status >= 400 &&
        response.status < 500 &&
        response.status !== 408 &&
        response.status !== 429
      ) {
        break;
      }
    } catch (error) {
      lastError =
        error instanceof Error && error.name === "AbortError"
          ? "Request timed out"
          : error instanceof Error
            ? error.message
            : String(error);
    } finally {
      clearTimeout(timeout);
    }
    if (attempt < config.maxRetries) {
      const backoff = Math.min(30_000, 500 * 2 ** attempt);
      await wait(backoff * (0.5 + random()));
    }
  }
  return {
    ok: false,
    attempts: config.maxRetries + 1,
    ...(lastStatus !== undefined ? { status: lastStatus } : {}),
    ...(lastError ? { error: lastError } : {}),
  };
}
