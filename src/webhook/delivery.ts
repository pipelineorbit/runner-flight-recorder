import type { Config } from "../config.js";
import type { FlightEvent, Snapshot, WorkflowIdentity } from "../schema.js";
import type { SessionStorage } from "../storage/session.js";
import { createBatch } from "./batching.js";
import { deliverWebhook } from "./client.js";

export class WebhookDelivery {
  private acknowledgedSnapshot = 0;
  private acknowledgedEvent = 0;
  private inFlight: Promise<void> | undefined;
  private lastDelivery = 0;
  private failure: Error | undefined;

  constructor(
    private readonly config: NonNullable<Config["webhook"]>,
    private readonly session: SessionStorage,
    private readonly workflow: WorkflowIdentity,
    private readonly snapshots: Snapshot[],
    private readonly events: FlightEvent[],
    private readonly failOnError: boolean,
  ) {}

  due(now = Date.now()): boolean {
    return !this.inFlight && now - this.lastDelivery >= this.config.intervalMs;
  }

  start(): void {
    if (!this.due()) return;
    this.lastDelivery = Date.now();
    this.inFlight = this.sendPending()
      .catch((error: unknown) => {
        this.failure =
          error instanceof Error ? error : new Error(String(error));
      })
      .finally(() => {
        this.inFlight = undefined;
      });
  }

  async flush(): Promise<void> {
    if (this.inFlight) await this.inFlight;
    if (this.failure) throw this.failure;
    await this.sendPending();
  }

  getFailure(): Error | undefined {
    return this.failure;
  }

  private async sendPending(): Promise<void> {
    const batch = createBatch(
      this.session.sessionId,
      this.workflow,
      this.snapshots,
      this.events,
      this.acknowledgedSnapshot,
      this.acknowledgedEvent,
    );
    if (!batch) return;
    const attempted = await this.session.appendEvent(
      "webhook_delivery_attempted",
      {
        snapshotRange: batch.sequenceRange.snapshots,
        eventRange: batch.sequenceRange.events,
      },
    );
    this.events.push(attempted);
    const result = await deliverWebhook(this.config, batch);
    if (result.ok) {
      this.acknowledgedSnapshot =
        batch.sequenceRange.snapshots?.last ?? this.acknowledgedSnapshot;
      this.acknowledgedEvent =
        batch.sequenceRange.events?.last ?? this.acknowledgedEvent;
      const event = await this.session.appendEvent(
        "webhook_delivery_succeeded",
        {
          attempts: result.attempts,
          status: result.status,
        },
      );
      this.events.push(event);
      return;
    }
    const event = await this.session.appendEvent("webhook_delivery_failed", {
      attempts: result.attempts,
      status: result.status ?? null,
      error: result.error ?? "unknown error",
    });
    this.events.push(event);
    if (this.failOnError) {
      throw new Error(
        `Webhook delivery failed: ${result.error ?? result.status}`,
      );
    }
  }
}
