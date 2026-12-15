import type { NexusModule } from "@nexus/contracts";
import {
  CoreEventBus,
  ModuleManager,
  createCapabilities,
  createDefaultPolicy,
  createLogger,
} from "@nexus/core";
import { createKvStore, createStorageProvider, initCoreDatabase } from "@nexus/database";
import { describe, expect, it } from "vitest";
import { createTestDriver } from "../packages/database/tests/node-sqlite-driver";

/** Módulo de ejemplo que usa Core + SQLite real: valida el flujo completo de un módulo. */
function notesModule(): NexusModule {
  return {
    manifest: {
      id: "notes",
      name: "Notas",
      version: "1.0.0",
      contractsVersion: "0.1.0",
      permissions: ["storage.own", "events.publish"],
      publishes: ["notes.created"],
    },
    migrations: [
      {
        version: 1,
        name: "init",
        sql: "CREATE TABLE {{ns}}notes (id INTEGER PRIMARY KEY, body TEXT NOT NULL)",
      },
    ],
    async init(ctx) {
      await ctx.storage.sql.execute("INSERT INTO {{ns}}notes (body) VALUES (?)", ["hola"]);
      ctx.events.publish("notes.created", { body: "hola" });
    },
  };
}

describe("integración Core + base de datos + módulo", () => {
  it("inicializa un módulo con migraciones y datos persistidos en su espacio", async () => {
    const driver = createTestDriver();
    await initCoreDatabase(driver);
    const logger = createLogger("test", []);
    const events = new CoreEventBus(logger);
    const seen: unknown[] = [];
    events.subscribe("notes.*", (e) => seen.push(e.payload));

    const manager = new ModuleManager({
      capabilities: createCapabilities("windows"),
      events,
      logger,
      policy: createDefaultPolicy(),
      storage: createStorageProvider(driver),
      settings: (id) => {
        const kv = createKvStore(driver, `settings:${id}`);
        return { get: kv.get, set: kv.set };
      },
    });
    manager.register(notesModule());
    await manager.initializeAll();

    expect(manager.get("notes")?.state).toBe("ready");
    expect(seen).toEqual([{ body: "hola" }]);
    expect(await driver.all("SELECT body FROM m_notes__notes")).toEqual([{ body: "hola" }]);
  });
});
