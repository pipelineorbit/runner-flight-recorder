export type ShutdownSignal =
  NodeJS.Signals | "uncaughtException" | "unhandledRejection";

export interface ShutdownController {
  readonly stopping: boolean;
  readonly signal: ShutdownSignal | undefined;
  wait(milliseconds: number): Promise<void>;
  request(signal: ShutdownSignal): void;
  dispose(): void;
}

export function createShutdownController(): ShutdownController {
  let stopping = false;
  let receivedSignal: ShutdownSignal | undefined;
  let wake: (() => void) | undefined;
  const request = (signal: ShutdownSignal): void => {
    if (stopping) return;
    stopping = true;
    receivedSignal = signal;
    wake?.();
  };
  const signals: NodeJS.Signals[] = ["SIGINT", "SIGTERM", "SIGHUP"];
  if (process.platform === "win32") signals.push("SIGBREAK");
  const handlers = new Map<NodeJS.Signals, () => void>();
  for (const signal of signals) {
    const handler = (): void => request(signal);
    handlers.set(signal, handler);
    process.on(signal, handler);
  }
  return {
    get stopping() {
      return stopping;
    },
    get signal() {
      return receivedSignal;
    },
    wait(milliseconds: number): Promise<void> {
      if (stopping) return Promise.resolve();
      return new Promise((resolve) => {
        const timeout = setTimeout(() => {
          wake = undefined;
          resolve();
        }, milliseconds);
        wake = () => {
          clearTimeout(timeout);
          wake = undefined;
          resolve();
        };
      });
    },
    request,
    dispose(): void {
      for (const [signal, handler] of handlers) process.off(signal, handler);
      wake?.();
    },
  };
}
