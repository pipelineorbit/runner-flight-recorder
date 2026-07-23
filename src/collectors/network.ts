import { getServers } from "node:dns";
import { networkInterfaces } from "node:os";
import { readFile } from "node:fs/promises";
import type { Collector, CollectorResult } from "./types.js";
import { warning } from "./types.js";
import { command, powershell } from "./command.js";

export interface NetworkCounters {
  interface: string;
  receiveBytes: number;
  receivePackets: number;
  receiveErrors: number;
  receiveDropped: number;
  transmitBytes: number;
  transmitPackets: number;
  transmitErrors: number;
  transmitDropped: number;
}

export function parseProcNetDev(text: string): NetworkCounters[] {
  return text
    .split(/\r?\n/)
    .slice(2)
    .flatMap((line) => {
      const [name, values] = line.split(":");
      if (!name || !values) return [];
      const fields = values.trim().split(/\s+/).map(Number);
      if (fields.length < 16 || fields.some(Number.isNaN)) return [];
      return [
        {
          interface: name.trim(),
          receiveBytes: fields[0]!,
          receivePackets: fields[1]!,
          receiveErrors: fields[2]!,
          receiveDropped: fields[3]!,
          transmitBytes: fields[8]!,
          transmitPackets: fields[9]!,
          transmitErrors: fields[10]!,
          transmitDropped: fields[11]!,
        },
      ];
    });
}

function interfaces(): Record<string, unknown>[] {
  return Object.entries(networkInterfaces()).flatMap(([name, addresses]) =>
    (addresses ?? []).map((address) => ({
      name,
      address: address.address,
      family: address.family,
      mac: address.mac,
      internal: address.internal,
      ...(address.netmask ? { netmask: address.netmask } : {}),
      ...(address.scopeid !== undefined ? { scopeId: address.scopeid } : {}),
    })),
  );
}

async function routes(): Promise<string[]> {
  if (process.platform === "linux") {
    return (await command("ip", ["route", "show"]))
      .trim()
      .split(/\r?\n/)
      .filter(Boolean);
  }
  if (process.platform === "darwin") {
    return (await command("netstat", ["-rn"]))
      .trim()
      .split(/\r?\n/)
      .filter(Boolean);
  }
  return JSON.parse(
    await powershell(
      "Get-NetRoute | Select-Object DestinationPrefix,NextHop,InterfaceAlias,RouteMetric | ConvertTo-Json -Compress",
    ),
  ) as string[];
}

async function activeConnections(): Promise<string[]> {
  if (process.platform === "win32") {
    const output = await powershell(
      "Get-NetTCPConnection | Select-Object LocalAddress,LocalPort,RemoteAddress,RemotePort,State,OwningProcess | ConvertTo-Json -Compress",
    );
    const parsed: unknown = JSON.parse(output);
    return (Array.isArray(parsed) ? parsed : [parsed]).map((row) =>
      JSON.stringify(row),
    );
  }
  return (await command("netstat", ["-an"]))
    .trim()
    .split(/\r?\n/)
    .filter((line) => /\b(ESTABLISHED|LISTEN)\b/i.test(line));
}

function proxyPresence(): Record<string, boolean> {
  return {
    http: Boolean(process.env.HTTP_PROXY || process.env.http_proxy),
    https: Boolean(process.env.HTTPS_PROXY || process.env.https_proxy),
    noProxy: Boolean(process.env.NO_PROXY || process.env.no_proxy),
  };
}

export class NetworkCollector implements Collector {
  readonly name = "network";
  constructor(private readonly includeConnections: boolean) {}

  async collect(): Promise<CollectorResult> {
    const warnings = [];
    let counters: NetworkCounters[] | null = null;
    if (process.platform === "linux") {
      counters = parseProcNetDev(
        await readFile("/proc/net/dev", "utf8"),
      ).filter((counter) => counter.interface !== "lo");
    } else {
      warnings.push(
        warning(
          this.name,
          "Interface byte and packet counters are unavailable",
        ),
      );
    }
    let routingTable: string[] = [];
    try {
      routingTable = await routes();
    } catch {
      warnings.push(warning(this.name, "Routing table is unavailable"));
    }
    let connections: string[] | null = null;
    if (this.includeConnections) {
      try {
        connections = await activeConnections();
      } catch {
        warnings.push(warning(this.name, "Active connections are unavailable"));
      }
    }
    return {
      data: {
        interfaces: interfaces(),
        counters,
        dnsServers: getServers(),
        routingTable,
        proxyConfigured: proxyPresence(),
        activeConnections: connections,
      },
      ...(warnings.length > 0 ? { warnings } : {}),
    };
  }
}
