export const SCHEMA_VERSION = "1.0";
export const ACTION_VERSION = "1.0.0";

export type CollectorName =
  "system" | "cpu" | "memory" | "disk" | "network" | "processes";

export interface WorkflowIdentity {
  repository?: string;
  workflow?: string;
  job?: string;
  runId?: string;
  runAttempt?: string;
  sha?: string;
  runnerName?: string;
  runnerEnvironment?: string;
}

export interface StructuredWarning {
  collector: string;
  message: string;
  code?: string;
}

export interface Snapshot {
  schemaVersion: string;
  sessionId: string;
  sequence: number;
  timestamp: string;
  durationMs: number;
  collectors: Partial<Record<CollectorName, Record<string, unknown>>>;
  errors: StructuredWarning[];
}

export interface FlightEvent {
  schemaVersion: string;
  sessionId: string;
  sequence: number;
  timestamp: string;
  type: string;
  details?: Record<string, unknown>;
}

export interface Manifest {
  schemaVersion: string;
  actionVersion: string;
  sessionId: string;
  startTime: string;
  workflow: WorkflowIdentity;
  enabledCollectors: CollectorName[];
  configuration: Record<string, unknown>;
  operatingSystem: Record<string, string>;
  actionRuntimeVersion: string;
}
