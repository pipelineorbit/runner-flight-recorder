import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parseDf, parseWindowsVolumes } from "../src/collectors/disk.js";
import { parseProcNetDev } from "../src/collectors/network.js";
import { parsePs, parseWindowsProcesses } from "../src/collectors/processes.js";

const fixture = (name: string): string =>
  readFileSync(join(import.meta.dirname, "fixtures", name), "utf8");

describe("operating-system parsers", () => {
  it("parses POSIX disk bytes", () => {
    expect(parseDf(fixture("df.txt"))[0]).toMatchObject({
      filesystem: "/dev/sda1",
      mountPoint: "/",
      totalBytes: 1024000,
      freeBytes: 614400,
      usedBytes: 409600,
      usagePercent: 40,
    });
  });

  it("parses Windows volumes", () => {
    expect(
      parseWindowsVolumes(fixture("windows-volumes.json"))[0],
    ).toMatchObject({
      mountPoint: "C:\\",
      filesystemType: "NTFS",
      totalBytes: 1000,
      freeBytes: 400,
      usedBytes: 600,
    });
  });

  it("parses Linux network counters", () => {
    expect(parseProcNetDev(fixture("proc-net-dev.txt"))[0]).toEqual({
      interface: "eth0",
      receiveBytes: 100,
      receivePackets: 2,
      receiveErrors: 3,
      receiveDropped: 4,
      transmitBytes: 200,
      transmitPackets: 6,
      transmitErrors: 7,
      transmitDropped: 8,
    });
  });

  it("omits command lines unless explicitly enabled and sanitizes secrets", () => {
    const text = fixture("ps.txt");
    expect(parsePs(text, false)[0]).not.toHaveProperty("commandLine");
    expect(parsePs(text, true)[0]?.commandLine).toContain("token=[REDACTED]");
  });

  it("parses Windows processes without command lines by default", () => {
    const process = parseWindowsProcesses(
      fixture("windows-processes.json"),
      false,
    )[0];
    expect(process).toMatchObject({ pid: 42, parentPid: 1, memoryBytes: 2048 });
    expect(process).not.toHaveProperty("commandLine");
  });
});
