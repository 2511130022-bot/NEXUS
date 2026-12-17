import type {
  ModuleMigration,
  NexusModuleKv,
  NexusModuleSettings,
  NexusModuleSql,
  NexusModuleStorage,
  SqlValue,
} from "@nexus/contracts";
import type { ModuleStorageProvider } from "@nexus/core";

/** `invoke` de Tauri (o cualquier doble con la misma firma). */
export type InvokeFn = (cmd: string, args?: Record<string, unknown>) => Promise<unknown>;

/** Códigos que devuelve el backend Rust (ver crates/nexus-db/src/error.rs). */
export type DatabaseErrorCode =
  | "UNAUTHORIZED"
  | "INVALID_ARGUMENT"
  | "NAMESPACE_VIOLATION"
  | "MIGRATION"
  | "SQL"
  | "LIMIT_EXCEEDED"
  | "INTERNAL"
  | "TRANSPORT";

export class NexusDatabaseError extends Error {
  constructor(
    public readonly code: DatabaseErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "NexusDatabaseError";
  }
}

const KNOWN_CODES = new Set<string>([
  "UNAUTHORIZED",
  "INVALID_ARGUMENT",
  "NAMESPACE_VIOLATION",
  "MIGRATION",
  "SQL",
  "LIMIT_EXCEEDED",
  "INTERNAL",
]);

/** Tauri rechaza la promesa con el valor serializado del error de Rust: `{ code, message }`. */
export function toDatabaseError(err: unknown): NexusDatabaseError {
  if (err instanceof NexusDatabaseError) return err;
  if (typeof err === "object" && err !== null) {
    const { code, message } = err as { code?: unknown; message?: unknown };
    if (typeof code === "string" && KNOWN_CODES.has(code) && typeof message === "string") {
      return new NexusDatabaseError(code as DatabaseErrorCode, message);
    }
  }
  const text =
    err instanceof Error ? err.message : typeof err === "string" ? err : JSON.stringify(err);
  return new NexusDatabaseError("TRANSPORT", text);
}

// ------------------------------------------------------------------ codificación de valores

export type JsonParam = null | number | string | { $int: string } | { $blob: number[] };

export function encodeParam(value: SqlValue): JsonParam {
  if (value === null) return null;
  if (typeof value === "string") return value;
  if (typeof value === "bigint") return { $int: value.toString() };
  if (value instanceof Uint8Array) return { $blob: Array.from(value) };
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new TypeError("Los parámetros numéricos deben ser finitos");
    // Un entero fuera del rango seguro ya perdió precisión en JS: se exige bigint explícito.
    if (Number.isInteger(value) && !Number.isSafeInteger(value)) {
      throw new TypeError("Entero fuera del rango seguro de JavaScript: pásalo como bigint");
    }
    return value;
  }
  throw new TypeError(`Parámetro SQL no soportado: ${typeof value}`);
}

/** Decodifica un valor devuelto por Rust: `{$int}` -> bigint, `{$blob}` -> Uint8Array. */
export function decodeValue(value: unknown): unknown {
  if (typeof value === "object" && value !== null && !Array.isArray(value)) {
    const obj = value as Record<string, unknown>;
    if (typeof obj["$int"] === "string") return BigInt(obj["$int"]);
    if (Array.isArray(obj["$blob"])) return Uint8Array.from(obj["$blob"] as number[]);
  }
  return value;
}

function decodeRow(row: unknown): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(row as Record<string, unknown>)) out[k] = decodeValue(v);
  return out;
}

function assertSerializable(value: unknown): void {
  if (JSON.stringify(value) === undefined) {
    throw new TypeError("El valor no es serializable a JSON");
  }
}

// ------------------------------------------------------------------ backend

/** Persistencia JSON de un valor del Core (configuración, disposición del dashboard…). */
export interface JsonPersistence {
  load(): Promise<unknown>;
  save(value: unknown): Promise<void>;
}

export interface TauriBackend {
  /** Implementa `ModuleStorageProvider` del Core sobre los comandos de Rust. */
  readonly storage: ModuleStorageProvider;
  /** Persistencia de un valor bajo `core/<key>`. */
  persistence(key: string): JsonPersistence;
  /** Ajustes de un módulo (`settings:<id>`), gestionados por el Core. */
  settings(moduleId: string): NexusModuleSettings;
}

/**
 * Reclama la sesión privilegiada del Core (una sola vez por carga de página) y devuelve los
 * adaptadores. El token del Core y los tokens de módulo permanecen en cierres: nunca se exponen
 * a los módulos, que solo reciben su `NexusModuleStorage`.
 */
export async function createTauriBackend(invoke: InvokeFn): Promise<TauriBackend> {
  const call = async <T>(cmd: string, args: Record<string, unknown>): Promise<T> => {
    try {
      return (await invoke(cmd, args)) as T;
    } catch (err) {
      throw toDatabaseError(err);
    }
  };

  const coreToken = await call<string>("db_claim_core_session", {});

  const moduleStorage = (token: string): NexusModuleStorage => {
    const kv: NexusModuleKv = {
      async get<T = unknown>(key: string) {
        const v = await call<unknown>("db_module_kv_get", { token, key });
        return v === null ? undefined : (v as T);
      },
      async set(key, value) {
        assertSerializable(value);
        await call("db_module_kv_set", { token, key, value });
      },
      delete: async (key) => void (await call("db_module_kv_delete", { token, key })),
      keys: () => call<string[]>("db_module_kv_keys", { token }),
    };
    const sql: NexusModuleSql = {
      execute: async (statement, params = []) =>
        call<{ changes: number }>("db_module_execute", {
          token,
          sql: statement,
          params: params.map(encodeParam),
        }),
      query: async <T = Record<string, unknown>>(
        statement: string,
        params: readonly SqlValue[] = [],
      ) => {
        const rows = await call<unknown[]>("db_module_query", {
          token,
          sql: statement,
          params: params.map(encodeParam),
        });
        return rows.map(decodeRow) as T[];
      },
    };
    return { kv, sql };
  };

  return {
    storage: {
      async forModule(moduleId: string, migrations: readonly ModuleMigration[]) {
        const token = await call<string>("db_register_module", {
          coreToken,
          moduleId,
          migrations: migrations.map(({ version, name, sql }) => ({ version, name, sql })),
        });
        return moduleStorage(token);
      },
    },
    persistence: (key) => ({
      async load() {
        const v = await call<unknown>("db_core_kv_get", { coreToken, scope: "core", key });
        return v === null ? undefined : v;
      },
      async save(value) {
        assertSerializable(value);
        await call("db_core_kv_set", { coreToken, scope: "core", key, value });
      },
    }),
    settings: (moduleId) => ({
      async get<T = unknown>(key: string) {
        const v = await call<unknown>("db_core_kv_get", {
          coreToken,
          scope: `settings:${moduleId}`,
          key,
        });
        return v === null ? undefined : (v as T);
      },
      async set(key, value) {
        assertSerializable(value);
        await call("db_core_kv_set", { coreToken, scope: `settings:${moduleId}`, key, value });
      },
    }),
  };
}
