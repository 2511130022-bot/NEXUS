import type { ModuleMigration } from "@nexus/contracts";
import { moduleMigrationSchema } from "@nexus/contracts";
import type { SqlDriver } from "./driver";

export class MigrationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "MigrationError";
  }
}

export const MIGRATIONS_TABLE = "nexus_migrations";

/** Suma de comprobación simple (FNV-1a 32 bits) para detectar migraciones editadas tras aplicarse. */
export function checksum(sql: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < sql.length; i++) {
    h ^= sql.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, "0");
}

export async function ensureMigrationsTable(driver: SqlDriver): Promise<void> {
  await driver.exec(
    `CREATE TABLE IF NOT EXISTS ${MIGRATIONS_TABLE} (
       scope TEXT NOT NULL,
       version INTEGER NOT NULL,
       name TEXT NOT NULL,
       checksum TEXT NOT NULL,
       applied_at TEXT NOT NULL,
       PRIMARY KEY (scope, version)
     )`,
  );
}

/**
 * Aplica las migraciones pendientes de un ámbito (`core` o id de módulo).
 * `transform` convierte el SQL de la migración (p. ej. resuelve `{{ns}}` y lo valida).
 * Devuelve las versiones aplicadas ahora.
 */
export async function runMigrations(
  driver: SqlDriver,
  scope: string,
  migrations: readonly ModuleMigration[],
  transform: (sql: string) => string = (s) => s,
  now: () => Date = () => new Date(),
): Promise<number[]> {
  const parsed = migrations.map((m) => {
    const r = moduleMigrationSchema.safeParse(m);
    if (!r.success)
      throw new MigrationError(`Migración inválida en "${scope}": ${r.error.message}`);
    return r.data;
  });
  parsed.forEach((m, i) => {
    if (m.version !== i + 1) {
      throw new MigrationError(
        `Las migraciones de "${scope}" deben ser 1..N sin huecos ni repeticiones (versión ${m.version} en posición ${i + 1})`,
      );
    }
  });

  await ensureMigrationsTable(driver);
  const applied = await driver.all<{ version: number; checksum: string }>(
    `SELECT version, checksum FROM ${MIGRATIONS_TABLE} WHERE scope = ? ORDER BY version`,
    [scope],
  );
  for (const row of applied) {
    const m = parsed[row.version - 1];
    if (!m) {
      throw new MigrationError(
        `La base de datos de "${scope}" está en la versión ${row.version}, más nueva que este código`,
      );
    }
    if (row.checksum !== checksum(m.sql)) {
      throw new MigrationError(
        `La migración ${row.version} de "${scope}" fue modificada tras aplicarse`,
      );
    }
  }

  const done: number[] = [];
  for (const m of parsed.slice(applied.length)) {
    const sql = transform(m.sql);
    await driver.transaction(async () => {
      await driver.exec(sql);
      await driver.run(
        `INSERT INTO ${MIGRATIONS_TABLE} (scope, version, name, checksum, applied_at) VALUES (?, ?, ?, ?, ?)`,
        [scope, m.version, m.name, checksum(m.sql), now().toISOString()],
      );
    });
    done.push(m.version);
  }
  return done;
}
