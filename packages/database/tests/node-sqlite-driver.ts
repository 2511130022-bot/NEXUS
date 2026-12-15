import { DatabaseSync } from "node:sqlite";
import type { SqlValue } from "@nexus/contracts";
import type { SqlDriver } from "../src";

/** Driver de pruebas sobre node:sqlite. No forma parte del producto. */
export function createTestDriver(path = ":memory:"): SqlDriver & { close(): void } {
  const db = new DatabaseSync(path);
  const bind = (p: readonly SqlValue[] = []) => p as never[];
  return {
    exec: async (sql) => void db.exec(sql),
    run: async (sql, params) => ({ changes: Number(db.prepare(sql).run(...bind(params)).changes) }),
    all: async <T>(sql: string, params?: readonly SqlValue[]) =>
      db.prepare(sql).all(...bind(params)) as T[],
    transaction: async (fn) => {
      db.exec("BEGIN");
      try {
        const r = await fn();
        db.exec("COMMIT");
        return r;
      } catch (e) {
        db.exec("ROLLBACK");
        throw e;
      }
    },
    close: () => db.close(),
  };
}
