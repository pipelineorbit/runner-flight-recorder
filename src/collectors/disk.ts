import { readFile } from "node:fs/promises";
import type { Collector, CollectorResult } from "./types.js";
import { warning } from "./types.js";
import { command, powershell } from "./command.js";

export interface FilesystemUsage {
  filesystem: string;
  mountPoint: string;
  filesystemType?: string;
  totalBytes: number;
  freeBytes: number;
  usedBytes: number;
  usagePercent: number;
  inodes?: {
    total: number;
    free: number;
    used: number;
    usagePercent: number;
  };
}

export function parseDf(text: string): FilesystemUsage[] {
  return text
    .trim()
    .split(/\r?\n/)
    .slice(1)
    .flatMap((line) => {
      const match = /^(\S+)\s+(\d+)\s+(\d+)\s+(\d+)\s+(\d+)%\s+(.+)$/.exec(
        line.trim(),
      );
      if (!match) return [];
      return [
        {
          filesystem: match[1]!,
          totalBytes: Number(match[2]) * 1024,
          usedBytes: Number(match[3]) * 1024,
          freeBytes: Number(match[4]) * 1024,
          usagePercent: Number(match[5]),
          mountPoint: match[6]!,
        },
      ];
    });
}

export function parseDfInodes(
  text: string,
): Map<string, FilesystemUsage["inodes"]> {
  const rows = parseDf(text);
  return new Map(
    rows.map((row) => [
      row.mountPoint,
      {
        total: row.totalBytes / 1024,
        used: row.usedBytes / 1024,
        free: row.freeBytes / 1024,
        usagePercent: row.usagePercent,
      },
    ]),
  );
}

export function parseLinuxMountTypes(text: string): Map<string, string> {
  return new Map(
    text.split(/\r?\n/).flatMap((line) => {
      const fields = line.split(" ");
      return fields.length >= 3
        ? [[fields[1]!.replaceAll("\\040", " "), fields[2]!]]
        : [];
    }),
  );
}

export function parseWindowsVolumes(text: string): FilesystemUsage[] {
  if (!text.trim()) return [];
  const parsed: unknown = JSON.parse(text);
  const rows = Array.isArray(parsed) ? parsed : [parsed];
  return rows.flatMap((item) => {
    const row = item as Record<string, unknown>;
    const totalBytes = Number(row.Size ?? 0);
    const freeBytes = Number(row.FreeSpace ?? 0);
    if (!row.DeviceID || totalBytes <= 0) return [];
    return [
      {
        filesystem: String(row.DeviceID),
        mountPoint: `${String(row.DeviceID)}\\`,
        ...(row.FileSystem ? { filesystemType: String(row.FileSystem) } : {}),
        totalBytes,
        freeBytes,
        usedBytes: totalBytes - freeBytes,
        usagePercent: ((totalBytes - freeBytes) / totalBytes) * 100,
      },
    ];
  });
}

async function linuxDiskIo(): Promise<Record<string, unknown>[]> {
  const text = await readFile("/proc/diskstats", "utf8");
  return text
    .trim()
    .split("\n")
    .flatMap((line) => {
      const fields = line.trim().split(/\s+/);
      if (fields.length < 14) return [];
      return [
        {
          device: fields[2],
          readsCompleted: Number(fields[3]),
          sectorsRead: Number(fields[5]),
          writesCompleted: Number(fields[7]),
          sectorsWritten: Number(fields[9]),
          ioTimeMs: Number(fields[12]),
        },
      ];
    });
}

export class DiskCollector implements Collector {
  readonly name = "disk";

  async collect(): Promise<CollectorResult> {
    try {
      if (process.platform === "win32") {
        const output = await powershell(
          'Get-CimInstance Win32_LogicalDisk -Filter "DriveType=3" | Select-Object DeviceID,FileSystem,Size,FreeSpace | ConvertTo-Json -Compress',
        );
        return {
          data: {
            filesystems: parseWindowsVolumes(output),
            diskIo: null,
          },
          warnings: [
            warning(
              this.name,
              "Inode and disk I/O data are unavailable on Windows",
            ),
          ],
        };
      }
      const [space, inode] = await Promise.all([
        command("df", ["-Pk"]),
        command("df", ["-Pi"]).catch(() => ""),
      ]);
      const filesystems = parseDf(space);
      const inodes = inode ? parseDfInodes(inode) : new Map();
      let mountTypes = new Map<string, string>();
      if (process.platform === "linux") {
        mountTypes = parseLinuxMountTypes(
          await readFile("/proc/mounts", "utf8"),
        );
      }
      for (const filesystem of filesystems) {
        const inodeUsage = inodes.get(filesystem.mountPoint);
        const filesystemType = mountTypes.get(filesystem.mountPoint);
        if (inodeUsage) filesystem.inodes = inodeUsage;
        if (filesystemType) filesystem.filesystemType = filesystemType;
      }
      const diskIo =
        process.platform === "linux"
          ? await linuxDiskIo().catch(() => null)
          : null;
      return {
        data: { filesystems, diskIo },
        ...(diskIo === null
          ? {
              warnings: [
                warning(this.name, "Disk I/O counters are unavailable"),
              ],
            }
          : {}),
      };
    } catch (error) {
      return {
        data: { filesystems: [], diskIo: null },
        warnings: [
          warning(
            this.name,
            `Disk collection failed: ${error instanceof Error ? error.message : String(error)}`,
            "COLLECTOR_ERROR",
          ),
        ],
      };
    }
  }
}
