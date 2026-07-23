import { describe, expect, it } from "vitest";
import { calculateCpuDelta } from "../src/collectors/cpu.js";
import { calculateMemory } from "../src/collectors/memory.js";

describe("collector calculations", () => {
  it("calculates CPU percentages from deltas", () => {
    const usage = calculateCpuDelta(
      { user: 100, nice: 0, sys: 50, idle: 850, irq: 0 },
      { user: 140, nice: 10, sys: 70, idle: 880, irq: 0 },
    );
    expect(usage.usagePercent).toBeCloseTo(70);
    expect(usage.idlePercent).toBeCloseTo(30);
    expect(usage.userPercent).toBeCloseTo(40);
  });

  it("calculates raw byte memory usage", () => {
    expect(calculateMemory(1000, 250)).toEqual({
      totalBytes: 1000,
      freeBytes: 250,
      usedBytes: 750,
      usagePercent: 75,
    });
  });
});
