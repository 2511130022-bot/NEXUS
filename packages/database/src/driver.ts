import type { SqlValue } from "@nexus/contracts";

/**
 * Abstracción mínima de SQLite. En producción la implementa el host Rust (Tauri);
 * en pruebas se usa `node:sqlite`. Ningún módulo recibe este objeto: solo el Core.
 */
export interface SqlDriver {
  exec(sql: string): Promise<void>;
  run(sql: string, params?: readonly SqlValue[]): Promise<{ changes: number }>;
  all<T = Record<string, unknown>>(sql: string, params?: readonly SqlValue[]): Promise<T[]>;
  /** Ejecuta `fn` en una transacción; revierte si lanza. */
  transaction<T>(fn: () => Promise<T>): Promise<T>;
}
