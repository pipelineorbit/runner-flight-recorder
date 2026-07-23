import { freemem, totalmem } from "node:os";
import { readFile } from "node:fs/promises";
import type { Collector, CollectorResult } from "./types.js";
import { warning } from "./types.js";
import { command } from "./command.js";

export interface MemoryUsage {
  totalBytes: number;
  freeBytes: number;
  usedBytes: number;
  usagePercent: number;
}

export function calculateMemory(
  totalBytes: number,
  freeBytes: number,
): MemoryUsage {
  const usedBytes = Math.max(0, totalBytes - freeBytes);
  return {
    totalBytes,
    freeBytes,
    usedBytes,
    usagePercent: totalBytes > 0 ? (usedBytes / totalBytes) * 100 : 0,
  };
}

async function swap(): Promise<Record<string, number> | null> {
  if (process.platform === "linux") {
    const text = await readFile("/proc/meminfo", "utf8");
    const value = (name: string): number => {
      const match = new RegExp(`^${name}:\\s+(\\d+)\\s+kB$`, "m").exec(text);
      return Number(match?.[1] ?? 0) * 1024;
    };
    const totalBytes = value("SwapTotal");
    const freeBytes = value("SwapFree");
    return { totalBytes, freeBytes, usedBytes: totalBytes - freeBytes };
  }
  if (process.platform === "darwin") {
    const text = await command("sysctl", ["-n", "vm.swapusage"]);
    const values = [...text.matchAll(/(total|used|free) = ([\d.]+)([MG])/g)];
    if (values.length === 0) return null;
    const parsed = Object.fromEntries(
      values.map((match) => [
        `${match[1]}Bytes`,
        Number(match[2]) * (match[3] === "G" ? 1024 ** 3 : 1024 ** 2),
      ]),
    );
    return parsed as Record<string, number>;
  }
  return null;
}

export class MemoryCollector implements Collector {
  readonly name = "memory";

  async collect(): Promise<CollectorResult> {
    try {
      const swapData = await swap();
      return {
        data: { ...calculateMemory(totalmem(), freemem()), swap: swapData },
        ...(swapData === null
          ? {
              warnings: [warning(this.name, "Swap information is unavailable")],
            }
          : {}),
      };
    } catch {
      return {
        data: { ...calculateMemory(totalmem(), freemem()), swap: null },
        warnings: [warning(this.name, "Swap information is unavailable")],
      };
    }
  }
}
