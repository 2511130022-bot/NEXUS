import {
  CoreEventBus,
  ModuleManager,
  createCapabilities,
  createDefaultPolicy,
  createLogger,
} from "@nexus/core";
import type { NexusModule } from "@nexus/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { NexusDatabaseError, createTauriBackend } from "../src";
import { buildHarness, rustAvailable, startHarness, type Harness } from "./rust-harness";

/**
 * Contrato TypeScript <-> Rust: el cliente habla con el código Rust REAL (crate nexus-db) a través
 * del arnés. Se omite si no hay toolchain de Rust. En CI debe ejecutarse siempre.
 */
describe.skipIf(!rustAvailable())("cliente TypeScript contra el backend Rust real", () => {
  let binary = "";
  let h: Harness;

  beforeAll(() => {
    binary = buildHarness();
  }, 300_000);
  afterAll(() => h?.stop());

  const fresh = () => {
    h?.stop();
    h = startHarness(binary);
    return h;
  };

  const tracks = [
    {
      version: 1,
      name: "tracks",
      sql: "CREATE TABLE {{ns}}tracks (id INTEGER PRIMARY KEY, title TEXT, big INTEGER, data BLOB)",
    },
  ];

  it("hace viaje de ida y vuelta con enteros de 64 bits, blobs, nulos y unicode", async () => {
    const backend = await createTauriBackend(fresh().invoke);
    const s = await backend.storage.forModule("music", tracks);
    await s.sql.execute("INSERT INTO {{ns}}tracks (title, big, data) VALUES (?, ?, ?)", [
      "canción ñ 🎵",
      9223372036854775807n,
      new Uint8Array([0, 128, 255]),
    ]);
    await s.sql.execute("INSERT INTO {{ns}}tracks (title, big, data) VALUES (?, ?, ?)", [
      null,
      7,
      null,
    ]);
    const rows = await s.sql.query<{
      title: string | null;
      big: bigint | number;
      data: Uint8Array | null;
    }>("SELECT title, big, data FROM {{ns}}tracks ORDER BY id");
    expect(rows[0]).toEqual({
      title: "canción ñ 🎵",
      big: 9223372036854775807n,
      data: new Uint8Array([0, 128, 255]),
    });
    expect(rows[1]).toEqual({ title: null, big: 7, data: null });
    expect((await s.sql.execute("DELETE FROM {{ns}}tracks WHERE big = ?", [7])).changes).toBe(1);
  });

  it("Rust impone el aislamiento y el cliente lo informa con código", async () => {
    const backend = await createTauriBackend(fresh().invoke);
    const music = await backend.storage.forModule("music", tracks);
    const academy = await backend.storage.forModule("academy", tracks);
    await academy.sql.execute("INSERT INTO {{ns}}tracks (title) VALUES ('privado')");
    for (const sql of [
      "SELECT * FROM m_academy__tracks",
      "SELECT * FROM nexus_kv",
      "SELECT * FROM sqlite_master",
      "SELECT count(*) FROM m_academy__tracks",
    ]) {
      await expect(music.sql.query(sql)).rejects.toMatchObject({
        name: "NexusDatabaseError",
        code: "NAMESPACE_VIOLATION",
      });
    }
    await expect(music.sql.execute("CREATE TABLE evil (id INTEGER)")).rejects.toMatchObject({
      code: "NAMESPACE_VIOLATION",
    });
    await expect(music.sql.execute("PRAGMA foreign_keys = OFF")).rejects.toMatchObject({
      code: "NAMESPACE_VIOLATION",
    });
    await expect(music.sql.query("SELEC 1")).rejects.toMatchObject({ code: "SQL" });
    // el KV está aislado por módulo
    await music.kv.set("volume", { v: 0.5 });
    expect(await music.kv.get("volume")).toEqual({ v: 0.5 });
    expect(await academy.kv.get("volume")).toBeUndefined();
    expect(await music.kv.keys()).toEqual(["volume"]);
    await music.kv.delete("volume");
    expect(await music.kv.get("volume")).toBeUndefined();
  });

  it("la sesión del Core se reclama una vez por carga y una recarga invalida todo", async () => {
    const host = fresh();
    const first = await createTauriBackend(host.invoke);
    const storage = await first.storage.forModule("music", tracks);
    await expect(createTauriBackend(host.invoke)).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    await host.reset();
    await expect(storage.sql.query("SELECT 1")).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    await expect(first.persistence("config").load()).rejects.toMatchObject({
      code: "UNAUTHORIZED",
    });
    const second = await createTauriBackend(host.invoke); // tras la recarga, el Core reclama de nuevo
    await second.storage.forModule("music", tracks);
  });

  it("persiste configuración y ajustes por ámbito", async () => {
    const backend = await createTauriBackend(fresh().invoke);
    const cfg = backend.persistence("config");
    expect(await cfg.load()).toBeUndefined();
    await cfg.save({ appearance: { themeId: "nexus-dusk", blur: 0.5 } });
    expect(await cfg.load()).toEqual({ appearance: { themeId: "nexus-dusk", blur: 0.5 } });
    await backend.settings("music").set("volume", 0.7);
    expect(await backend.settings("music").get("volume")).toBe(0.7);
    expect(await backend.settings("academy").get("volume")).toBeUndefined();
  });

  it("migraciones erróneas llegan como MIGRATION y ids inválidos como INVALID_ARGUMENT", async () => {
    const backend = await createTauriBackend(fresh().invoke);
    await expect(
      backend.storage.forModule("music", [{ version: 1, name: "mala", sql: "NO ES SQL" }]),
    ).rejects.toMatchObject({ code: "MIGRATION" });
    await expect(backend.storage.forModule("Core", tracks)).rejects.toMatchObject({
      code: "INVALID_ARGUMENT",
    });
    await expect(backend.storage.forModule("core", tracks)).rejects.toBeInstanceOf(
      NexusDatabaseError,
    );
  });

  it("flujo completo: el ModuleManager del Core inicializa un módulo sobre SQLite real", async () => {
    const backend = await createTauriBackend(fresh().invoke);
    const logger = createLogger("test", []);
    const events = new CoreEventBus(logger);
    const manager = new ModuleManager({
      capabilities: createCapabilities("windows"),
      events,
      logger,
      policy: createDefaultPolicy(),
      storage: backend.storage,
      settings: (id) => backend.settings(id),
    });
    const good: NexusModule = {
      manifest: {
        id: "notes",
        name: "Notas",
        version: "1.0.0",
        contractsVersion: "0.1.0",
        permissions: ["storage.own"],
      },
      migrations: [
        { version: 1, name: "n", sql: "CREATE TABLE {{ns}}n (id INTEGER PRIMARY KEY, body TEXT)" },
      ],
      async init(ctx) {
        await ctx.storage.sql.execute("INSERT INTO {{ns}}n (body) VALUES (?)", ["hola"]);
        expect(await ctx.storage.sql.query("SELECT body FROM {{ns}}n")).toEqual([{ body: "hola" }]);
      },
    };
    const nosy: NexusModule = {
      manifest: {
        id: "nosy",
        name: "Curioso",
        version: "1.0.0",
        contractsVersion: "0.1.0",
        permissions: ["storage.own"],
      },
      migrations: [{ version: 1, name: "n", sql: "CREATE TABLE {{ns}}n (id INTEGER)" }],
      async init(ctx) {
        await ctx.storage.sql.query("SELECT * FROM m_notes__n");
      },
    };
    manager.register(good);
    manager.register(nosy);
    await manager.initializeAll();
    expect(manager.get("notes")?.state).toBe("ready");
    expect(manager.get("nosy")?.state).toBe("failed");
    expect(manager.get("nosy")?.reason).toMatch(/fuera del espacio/);
  });
});
