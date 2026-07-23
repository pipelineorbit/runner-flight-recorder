import type { Collector, CollectorResult } from "./types.js";
import { warning } from "./types.js";
import { command, powershell } from "./command.js";
import { sanitizeCommandLine } from "../security/redaction.js";

export interface ProcessInfo {
  pid: number;
  parentPid: number;
  name: string;
  state?: string;
  cpuPercent?: number;
  memoryBytes?: number;
  elapsedSeconds?: number;
  commandLine?: string;
}

export function parsePs(
  text: string,
  includeCommandLine: boolean,
): ProcessInfo[] {
  return text
    .trim()
    .split(/\r?\n/)
    .slice(1)
    .flatMap((line) => {
      const match =
        /^\s*(\d+)\s+(\d+)\s+(\S+)\s+([\d.]+)\s+(\d+)\s+(\d+)\s+(\S+)(?:\s+(.*))?$/.exec(
          line,
        );
      if (!match) return [];
      return [
        {
          pid: Number(match[1]),
          parentPid: Number(match[2]),
          name: match[3]!,
          cpuPercent: Number(match[4]),
          memoryBytes: Number(match[5]) * 1024,
          elapsedSeconds: Number(match[6]),
          state: match[7]!,
          ...(includeCommandLine && match[8]
            ? { commandLine: sanitizeCommandLine(match[8]) }
            : {}),
        },
      ];
    });
}

export function parseWindowsProcesses(
  text: string,
  includeCommandLine: boolean,
): ProcessInfo[] {
  if (!text.trim()) return [];
  const parsed: unknown = JSON.parse(text);
  return (Array.isArray(parsed) ? parsed : [parsed]).flatMap((item) => {
    const row = item as Record<string, unknown>;
    if (!row.ProcessId) return [];
    return [
      {
        pid: Number(row.ProcessId),
        parentPid: Number(row.ParentProcessId ?? 0),
        name: String(row.Name ?? "unknown"),
        ...(row.WorkingSetSize !== undefined
          ? { memoryBytes: Number(row.WorkingSetSize) }
          : {}),
        ...(includeCommandLine && row.CommandLine
          ? { commandLine: sanitizeCommandLine(String(row.CommandLine)) }
          : {}),
      },
    ];
  });
}

export class ProcessesCollector implements Collector {
  readonly name = "processes";
  constructor(private readonly includeCommandLine: boolean) {}

  async collect(): Promise<CollectorResult> {
    try {
      if (process.platform === "win32") {
        const commandLine = this.includeCommandLine ? ",CommandLine" : "";
        const output = await powershell(
          `Get-CimInstance Win32_Process | Select-Object ProcessId,ParentProcessId,Name,WorkingSetSize${commandLine} | ConvertTo-Json -Compress`,
        );
        return {
          data: {
            processes: parseWindowsProcesses(output, this.includeCommandLine),
          },
          warnings: [
            warning(
              this.name,
              "Per-process CPU, state, and elapsed time are unavailable on Windows",
            ),
          ],
        };
      }
      const args = [
        "-e",
        "-o",
        this.includeCommandLine
          ? "pid=PID,ppid=PPID,comm=NAME,%cpu=CPU,rss=RSS,etimes=ELAPSED,state=STATE,args=COMMAND"
          : "pid=PID,ppid=PPID,comm=NAME,%cpu=CPU,rss=RSS,etimes=ELAPSED,state=STATE",
      ];
      return {
        data: {
          processes: parsePs(
            await command("ps", args),
            this.includeCommandLine,
          ),
        },
      };
    } catch (error) {
      return {
        data: { processes: [] },
        warnings: [
          warning(
            this.name,
            `Process collection failed: ${error instanceof Error ? error.message : String(error)}`,
            "COLLECTOR_ERROR",
          ),
        ],
      };
    }
  }
}
