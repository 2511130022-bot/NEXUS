import { describe, expect, it } from "vitest";
import {
  MigrationError,
  NamespaceViolationError,
  createModuleStorage,
  initCoreDatabase,
  runMigrations,
  scopeSql,
  namespacePrefix,
  createKvStore,
} from "../src";
import { createTestDriver } from "./node-sqlite-driver";

const m1 = {
  version: 1,
  name: "tracks",
  sql: "CREATE TABLE {{ns}}tracks (id INTEGER PRIMARY KEY, title TEXT NOT NULL)",
};

describe("migraciones", () => {
  it("aplica pendientes una sola vez y es idempotente", async () => {
    const d = createTestDriver();
    const t = (s: string) => scopeSql("music", s);
    expect(await runMigrations(d, "music", [m1], t)).toEqual([1]);
    expect(await runMigrations(d, "music", [m1], t)).toEqual([]);
    const m2 = { version: 2, name: "idx", sql: "CREATE INDEX {{ns}}i ON {{ns}}tracks(title)" };
    expect(await runMigrations(d, "music", [m1, m2], t)).toEqual([2]);
  });
  it("rechaza huecos, edición de migraciones aplicadas y bases más nuevas que el código", async () => {
    const d = createTestDriver();
    await expect(runMigrations(d, "x", [{ ...m1, version: 2 }])).rejects.toThrow(MigrationError);
    await runMigrations(d, "music", [m1], (s) => s.replace("{{ns}}", ""));
    await expect(runMigrations(d, "music", [{ ...m1, sql: m1.sql + " " }])).rejects.toThrow(
      /modificada/,
    );
    await expect(runMigrations(d, "music", [])).rejects.toThrow(/más nueva/);
  });
  it("revierte una migración fallida y no la registra", async () => {
    const d = createTestDriver();
    const bad = { version: 1, name: "bad", sql: "CREATE TABLE t (id INTEGER); THIS IS NOT SQL" };
    await expect(runMigrations(d, "m", [bad])).rejects.toThrow();
    const rows = await d.all("SELECT * FROM nexus_migrations WHERE scope = 'm'");
    expect(rows).toHaveLength(0);
  });
});

describe("namespaces", () => {
  it("genera prefijos estables", () => {
    expect(namespacePrefix("music")).toBe("m_music__");
    expect(namespacePrefix("my-module")).toBe("m_my_module__");
  });
  it("bloquea tablas ajenas, del Core y sentencias peligrosas", () => {
    expect(scopeSql("music", "SELECT * FROM {{ns}}tracks")).toBe("SELECT * FROM m_music__tracks");
    expect(() => scopeSql("music", "SELECT * FROM m_academy__grades")).toThrow(
      NamespaceViolationError,
    );
    expect(() => scopeSql("music", "SELECT * FROM nexus_kv")).toThrow(NamespaceViolationError);
    expect(() => scopeSql("music", "ATTACH DATABASE 'x.db' AS x")).toThrow(NamespaceViolationError);
    expect(() => scopeSql("music", "SELECT * FROM sqlite_master")).toThrow(NamespaceViolationError);
    expect(() => scopeSql("a", "SELECT * FROM m_a_b__t")).toThrow(NamespaceViolationError);
  });
});

describe("almacenamiento de módulo", () => {
  it("aísla los datos entre módulos", async () => {
    const d = createTestDriver();
    await initCoreDatabase(d);
    const music = await createModuleStorage(d, "music", [m1]);
    const academy = await createModuleStorage(d, "academy", [
      {
        version: 1,
        name: "grades",
        sql: "CREATE TABLE {{ns}}tracks (id INTEGER PRIMARY KEY, note TEXT)",
      },
    ]);
    await music.sql.execute("INSERT INTO {{ns}}tracks (title) VALUES (?)", ["Aurora"]);
    expect(await music.sql.query("SELECT title FROM {{ns}}tracks")).toEqual([{ title: "Aurora" }]);
    expect(await academy.sql.query("SELECT * FROM {{ns}}tracks")).toEqual([]);
    await expect(academy.sql.query("SELECT * FROM m_music__tracks")).rejects.toThrow(
      NamespaceViolationError,
    );
  });
  it("kv separado por ámbito y con upsert", async () => {
    const d = createTestDriver();
    await initCoreDatabase(d);
    const a = createKvStore(d, "module:a");
    const b = createKvStore(d, "module:b");
    await a.set("volume", 0.4);
    await a.set("volume", 0.7);
    expect(await a.get("volume")).toBe(0.7);
    expect(await b.get("volume")).toBeUndefined();
    expect(await a.keys()).toEqual(["volume"]);
    await a.delete("volume");
    expect(await a.get("volume")).toBeUndefined();
  });
});
