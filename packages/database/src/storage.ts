import type { ModuleMigration, NexusModuleStorage, SqlValue } from "@nexus/contracts";
import type { ModuleStorageProvider } from "@nexus/core";
import type { SqlDriver } from "./driver";
import { runMigrations } from "./migrations";
import { scopeSql } from "./namespace";

/** Migraciones del propio Core (ámbito `core`). */
export const CORE_MIGRATIONS: readonly ModuleMigration[] = [
  {
    version: 1,
    name: "kv",
    sql: `CREATE TABLE nexus_kv (
            scope TEXT NOT NULL,
            key TEXT NOT NULL,
            value TEXT NOT NULL,
            updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
            PRIMARY KEY (scope, key)
          )`,
  },
];

export async function initCoreDatabase(driver: SqlDriver): Promise<void> {
  await runMigrations(driver, "core", CORE_MIGRATIONS);
}

export function createKvStore(driver: SqlDriver, scope: string) {
  return {
    async get<T = unknown>(key: string): Promise<T | undefined> {
      const rows = await driver.all<{ value: string }>(
        "SELECT value FROM nexus_kv WHERE scope = ? AND key = ?",
        [scope, key],
      );
      const row = rows[0];
      return row ? (JSON.parse(row.value) as T) : undefined;
    },
    async set(key: string, value: unknown): Promise<void> {
      const json = JSON.stringify(value);
      if (json === undefined) throw new TypeError("El valor no es serializable a JSON");
      await driver.run(
        `INSERT INTO nexus_kv (scope, key, value) VALUES (?, ?, ?)
         ON CONFLICT(scope, key) DO UPDATE SET value = excluded.value,
         updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')`,
        [scope, key, json],
      );
    },
    async delete(key: string): Promise<void> {
      await driver.run("DELETE FROM nexus_kv WHERE scope = ? AND key = ?", [scope, key]);
    },
    async keys(): Promise<string[]> {
      const rows = await driver.all<{ key: string }>(
        "SELECT key FROM nexus_kv WHERE scope = ? ORDER BY key",
        [scope],
      );
      return rows.map((r) => r.key);
    },
  };
}

export async function createModuleStorage(
  driver: SqlDriver,
  moduleId: string,
  migrations: readonly ModuleMigration[],
): Promise<NexusModuleStorage> {
  await runMigrations(driver, moduleId, migrations, (sql) => scopeSql(moduleId, sql));
  return {
    kv: createKvStore(driver, `module:${moduleId}`),
    sql: {
      // async: los errores de validación deben llegar como promesa rechazada, nunca como excepción síncrona.
      execute: async (sql, params: readonly SqlValue[] = []) =>
        driver.run(scopeSql(moduleId, sql), params),
      query: async (sql, params: readonly SqlValue[] = []) =>
        driver.all(scopeSql(moduleId, sql), params),
    },
  };
}

export function createStorageProvider(driver: SqlDriver): ModuleStorageProvider {
  return { forModule: (id, migrations) => createModuleStorage(driver, id, migrations) };
}
