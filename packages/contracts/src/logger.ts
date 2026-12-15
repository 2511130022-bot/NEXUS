export type NexusLogLevel = "debug" | "info" | "warn" | "error";

export interface NexusLogger {
  debug(message: string, data?: unknown): void;
  info(message: string, data?: unknown): void;
  warn(message: string, data?: unknown): void;
  error(message: string, data?: unknown): void;
  /** Crea un logger con un ámbito anidado (`music.scanner`). */
  child(scope: string): NexusLogger;
}

export interface NexusLogEntry {
  level: NexusLogLevel;
  scope: string;
  message: string;
  data?: unknown;
  timestamp: string;
}
