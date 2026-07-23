import { cpus, loadavg } from "node:os";
import type { Collector, CollectorResult } from "./types.js";

export interface CpuTimes {
  user: number;
  nice: number;
  sys: number;
  idle: number;
  irq: number;
}

export interface CpuUtilization {
  usagePercent: number;
  userPercent: number;
  systemPercent: number;
  idlePercent: number;
  otherPercent: number;
}

function total(times: CpuTimes): number {
  return times.user + times.nice + times.sys + times.idle + times.irq;
}

export function calculateCpuDelta(
  previous: CpuTimes,
  current: CpuTimes,
): CpuUtilization {
  const delta = {
    user: Math.max(0, current.user - previous.user),
    nice: Math.max(0, current.nice - previous.nice),
    sys: Math.max(0, current.sys - previous.sys),
    idle: Math.max(0, current.idle - previous.idle),
    irq: Math.max(0, current.irq - previous.irq),
  };
  const elapsed = total(delta);
  if (elapsed === 0) {
    return {
      usagePercent: 0,
      userPercent: 0,
      systemPercent: 0,
      idlePercent: 100,
      otherPercent: 0,
    };
  }
  const percent = (value: number): number => (value / elapsed) * 100;
  return {
    usagePercent: percent(elapsed - delta.idle),
    userPercent: percent(delta.user),
    systemPercent: percent(delta.sys),
    idlePercent: percent(delta.idle),
    otherPercent: percent(delta.nice + delta.irq),
  };
}

function aggregate(values: CpuTimes[]): CpuTimes {
  return values.reduce(
    (sum, value) => ({
      user: sum.user + value.user,
      nice: sum.nice + value.nice,
      sys: sum.sys + value.sys,
      idle: sum.idle + value.idle,
      irq: sum.irq + value.irq,
    }),
    { user: 0, nice: 0, sys: 0, idle: 0, irq: 0 },
  );
}

export class CpuCollector implements Collector {
  readonly name = "cpu";
  private previous?: CpuTimes[];

  async collect(): Promise<CollectorResult> {
    const cpuInfo = cpus();
    const current = cpuInfo.map(({ times }) => ({ ...times }));
    const previous = this.previous;
    this.previous = current;
    return {
      data: {
        model: cpuInfo[0]?.model ?? "unknown",
        logicalCpuCount: cpuInfo.length,
        loadAverages: process.platform === "win32" ? null : loadavg(),
        aggregate: previous
          ? calculateCpuDelta(aggregate(previous), aggregate(current))
          : null,
        perCore: previous
          ? current.map((value, index) =>
              calculateCpuDelta(previous[index] ?? value, value),
            )
          : [],
        sampleStatus: previous ? "complete" : "baseline",
      },
    };
  }
}
