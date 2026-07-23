import type { Config } from "../config.js";
import type { Collector, CollectorResult } from "./types.js";
import { SystemCollector } from "./system.js";
import { CpuCollector } from "./cpu.js";
import { MemoryCollector } from "./memory.js";
import { DiskCollector } from "./disk.js";
import { NetworkCollector } from "./network.js";
import { ProcessesCollector } from "./processes.js";

export function createCollectors(config: Config): Collector[] {
  const available: Record<string, () => Collector> = {
    system: () => new SystemCollector(),
    cpu: () => new CpuCollector(),
    memory: () => new MemoryCollector(),
    disk: () => new DiskCollector(),
    network: () => new NetworkCollector(config.includeActiveConnections),
    processes: () => new ProcessesCollector(config.includeProcessCommandLine),
  };
  return config.collectors.map((name) => available[name]!());
}

export async function safeCollect(
  collector: Collector,
): Promise<CollectorResult> {
  try {
    return await collector.collect();
  } catch (error) {
    return {
      data: {},
      warnings: [
        {
          collector: collector.name,
          code: "COLLECTOR_ERROR",
          message: error instanceof Error ? error.message : String(error),
        },
      ],
    };
  }
}
