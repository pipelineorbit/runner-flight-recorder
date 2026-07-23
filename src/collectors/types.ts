import type { CollectorName, StructuredWarning } from "../schema.js";

export interface CollectorResult {
  data: Record<string, unknown>;
  warnings?: StructuredWarning[];
}

export interface Collector {
  name: CollectorName;
  collect(): Promise<CollectorResult>;
}

export function warning(
  collector: CollectorName,
  message: string,
  code = "UNAVAILABLE",
): StructuredWarning {
  return { collector, message, code };
}
