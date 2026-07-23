import { describe, expect, it } from "vitest";
import { isCollectorError } from "../src/main.js";

describe("collector warnings", () => {
  it("distinguishes collector failures from unavailable platform data", () => {
    expect(
      isCollectorError({
        collector: "memory",
        code: "UNAVAILABLE",
        message: "Swap information is unavailable",
      }),
    ).toBe(false);
    expect(
      isCollectorError({
        collector: "disk",
        code: "COLLECTOR_ERROR",
        message: "Disk collection failed",
      }),
    ).toBe(true);
  });
});
