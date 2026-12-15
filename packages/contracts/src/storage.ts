import { z } from "zod";

export type SqlValue = string | number | bigint | null | Uint8Array;

/**
 * Migración de un módulo. `version` empieza en 1 y crece sin huecos.
 * Usa `{{ns}}` como prefijo de cada tabla: `CREATE TABLE {{ns}}tracks (...)`.
 */
export const moduleMigrationSchema = z.object({
  version: z.number().int().positive(),
  name: z.string().min(1),
  sql: z.string().min(1),
});
export type ModuleMigration = z.infer<typeof moduleMigrationSchema>;

export interface NexusModuleKv {
  get<T = unknown>(key: string): Promise<T | undefined>;
  set(key: string, value: unknown): Promise<void>;
  delete(key: string): Promise<void>;
  keys(): Promise<string[]>;
}

export interface NexusModuleSql {
  execute(sql: string, params?: readonly SqlValue[]): Promise<{ changes: number }>;
  query<T = Record<string, unknown>>(sql: string, params?: readonly SqlValue[]): Promise<T[]>;
}

/**
 * Único acceso a datos de un módulo. Solo ve su propio espacio:
 * ni las tablas de otros módulos ni las del Core.
 */
export interface NexusModuleStorage {
  readonly kv: NexusModuleKv;
  readonly sql: NexusModuleSql;
}
