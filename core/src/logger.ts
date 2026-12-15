import type { NexusLogEntry, NexusLogger, NexusLogLevel } from "@nexus/contracts";

export type LogSink = (entry: NexusLogEntry) => void;

const LEVEL_ORDER: Record<NexusLogLevel, number> = { debug: 0, info: 1, warn: 2, error: 3 };

export const consoleSink: LogSink = (e) => {
  const line = `[${e.timestamp}] ${e.level.toUpperCase()} ${e.scope}: ${e.message}`;
  const fn = e.level === "error" ? console.error : e.level === "warn" ? console.warn : console.log;
  if (e.data === undefined) fn(line);
  else fn(line, e.data);
};

/** Buffer circular en memoria: sirve para pantallas de diagnóstico y para pruebas. */
export function createMemorySink(capacity = 500): {
  sink: LogSink;
  entries: () => NexusLogEntry[];
} {
  const buffer: NexusLogEntry[] = [];
  return {
    sink: (e) => {
      buffer.push(e);
      if (buffer.length > capacity) buffer.shift();
    },
    entries: () => [...buffer],
  };
}

export function createLogger(
  scope: string,
  sinks: readonly LogSink[],
  minLevel: NexusLogLevel = "info",
  now: () => Date = () => new Date(),
): NexusLogger {
  const emit = (level: NexusLogLevel, message: string, data?: unknown) => {
    if (LEVEL_ORDER[level] < LEVEL_ORDER[minLevel]) return;
    const entry: NexusLogEntry = {
      level,
      scope,
      message,
      timestamp: now().toISOString(),
      ...(data === undefined ? {} : { data }),
    };
    for (const sink of sinks) {
      try {
        sink(entry);
      } catch {
        /* un sink defectuoso nunca debe romper la aplicación */
      }
    }
  };
  return {
    debug: (m, d) => emit("debug", m, d),
    info: (m, d) => emit("info", m, d),
    warn: (m, d) => emit("warn", m, d),
    error: (m, d) => emit("error", m, d),
    child: (child) => createLogger(`${scope}.${child}`, sinks, minLevel, now),
  };
}
