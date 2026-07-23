import { describe, expect, it, vi } from "vitest";
import { parseConfig } from "../src/config.js";

function inputs(values: Record<string, string>) {
  return (name: string): string => values[name] ?? "";
}

describe("parseConfig", () => {
  it("applies safe defaults", () => {
    const config = parseConfig(inputs({}));
    expect(config.collectors).toEqual([
      "system",
      "cpu",
      "memory",
      "disk",
      "network",
      "processes",
    ]);
    expect(config.intervalMs).toBe(15_000);
    expect(config.includeProcessCommandLine).toBe(false);
  });

  it("selects and deduplicates collectors", () => {
    expect(
      parseConfig(inputs({ collectors: "cpu, memory,cpu" })).collectors,
    ).toEqual(["cpu", "memory"]);
  });

  it("rejects unknown collectors and abusive intervals", () => {
    expect(() => parseConfig(inputs({ collectors: "cpu,gpu" }))).toThrow(
      "Unknown collector(s): gpu",
    );
    expect(() => parseConfig(inputs({ "interval-seconds": "1" }))).toThrow(
      "interval-seconds must be an integer between 5 and 3600",
    );
  });

  it("masks webhook credentials immediately", () => {
    const secret = vi.fn();
    const config = parseConfig(
      inputs({
        "webhook-url": "https://example.test/ingest",
        "webhook-token": "top-secret",
        "webhook-headers": '{"X-Key":"header-secret"}',
      }),
      secret,
    );
    expect(config.webhook?.token).toBe("top-secret");
    expect(secret).toHaveBeenCalledWith("top-secret");
    expect(secret).toHaveBeenCalledWith("header-secret");
  });

  it("rejects non-local cleartext webhooks", () => {
    expect(() =>
      parseConfig(inputs({ "webhook-url": "http://example.test/ingest" })),
    ).toThrow("webhook-url must use HTTPS");
  });
});
