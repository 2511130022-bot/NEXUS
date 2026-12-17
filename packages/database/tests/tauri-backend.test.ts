import { describe, expect, it } from "vitest";
import {
  NexusDatabaseError,
  createTauriBackend,
  decodeValue,
  encodeParam,
  toDatabaseError,
  type InvokeFn,
} from "../src";

describe("codificación de valores", () => {
  it("codifica los tipos SQL al formato acordado con Rust", () => {
    expect(encodeParam(null)).toBeNull();
    expect(encodeParam("hola")).toBe("hola");
    expect(encodeParam(4.5)).toBe(4.5);
    expect(encodeParam(42)).toBe(42);
    expect(encodeParam(9223372036854775807n)).toEqual({ $int: "9223372036854775807" });
    expect(encodeParam(new Uint8Array([0, 1, 255]))).toEqual({ $blob: [0, 1, 255] });
  });
  it("rechaza números que perderían precisión o no son finitos", () => {
    expect(() => encodeParam(2 ** 60)).toThrow(/bigint/);
    expect(() => encodeParam(Number.NaN)).toThrow(/finitos/);
    expect(() => encodeParam(Number.POSITIVE_INFINITY)).toThrow(/finitos/);
    expect(() => encodeParam(true as never)).toThrow(/no soportado/);
  });
  it("decodifica enteros grandes y blobs", () => {
    expect(decodeValue({ $int: "9223372036854775807" })).toBe(9223372036854775807n);
    expect(decodeValue({ $blob: [1, 2] })).toEqual(new Uint8Array([1, 2]));
    expect(decodeValue("texto")).toBe("texto");
    expect(decodeValue(null)).toBeNull();
    expect(decodeValue(3)).toBe(3);
    expect(decodeValue({ otra: 1 })).toEqual({ otra: 1 });
  });
});

describe("errores", () => {
  it("convierte el error serializado de Rust", () => {
    const e = toDatabaseError({ code: "NAMESPACE_VIOLATION", message: "no" });
    expect(e).toBeInstanceOf(NexusDatabaseError);
    expect(e.code).toBe("NAMESPACE_VIOLATION");
    expect(e.message).toBe("no");
  });
  it("clasifica lo desconocido como fallo de transporte", () => {
    expect(toDatabaseError("boom").code).toBe("TRANSPORT");
    expect(toDatabaseError(new Error("x")).message).toBe("x");
    expect(toDatabaseError({ code: "RARO", message: "m" }).code).toBe("TRANSPORT");
    expect(toDatabaseError(undefined).code).toBe("TRANSPORT");
  });
});

function recorder(responses: Record<string, unknown> = {}) {
  const calls: { cmd: string; args: Record<string, unknown> }[] = [];
  const invoke: InvokeFn = async (cmd, args = {}) => {
    calls.push({ cmd, args });
    const r = responses[cmd];
    if (r instanceof Error) throw r;
    return typeof r === "function" ? (r as (a: unknown) => unknown)(args) : (r ?? null);
  };
  return { invoke, calls };
}

describe("createTauriBackend (invoke simulado)", () => {
  it("reclama la sesión del Core al crearse y la reutiliza en cada llamada", async () => {
    const { invoke, calls } = recorder({
      db_claim_core_session: "CORE",
      db_register_module: "TOK",
    });
    const backend = await createTauriBackend(invoke);
    expect(calls).toEqual([{ cmd: "db_claim_core_session", args: {} }]);
    const storage = await backend.storage.forModule("music", [
      { version: 1, name: "t", sql: "CREATE TABLE {{ns}}t (id INTEGER)" },
    ]);
    expect(calls[1]).toEqual({
      cmd: "db_register_module",
      args: {
        coreToken: "CORE",
        moduleId: "music",
        migrations: [{ version: 1, name: "t", sql: "CREATE TABLE {{ns}}t (id INTEGER)" }],
      },
    });
    await storage.sql.execute("INSERT INTO {{ns}}t VALUES (?)", [1n, new Uint8Array([9])]);
    expect(calls[2]).toEqual({
      cmd: "db_module_execute",
      args: {
        token: "TOK",
        sql: "INSERT INTO {{ns}}t VALUES (?)",
        params: [{ $int: "1" }, { $blob: [9] }],
      },
    });
  });

  it("decodifica filas y trata null como ausencia en el KV", async () => {
    const { invoke } = recorder({
      db_claim_core_session: "CORE",
      db_register_module: "TOK",
      db_module_query: [{ id: { $int: "5" }, blob: { $blob: [1] }, t: "x" }],
      db_module_kv_get: null,
    });
    const storage = await (await createTauriBackend(invoke)).storage.forModule("music", []);
    expect(await storage.sql.query("SELECT 1")).toEqual([
      { id: 5n, blob: new Uint8Array([1]), t: "x" },
    ]);
    expect(await storage.kv.get("k")).toBeUndefined();
  });

  it("el token del módulo no se expone en el objeto de almacenamiento", async () => {
    const { invoke } = recorder({
      db_claim_core_session: "CORE-SECRETO",
      db_register_module: "MOD-SECRETO",
    });
    const backend = await createTauriBackend(invoke);
    const storage = await backend.storage.forModule("music", []);
    for (const obj of [backend, storage, storage.sql, storage.kv]) {
      expect(JSON.stringify(Object.keys(obj))).not.toMatch(/token/i);
      expect(Object.values(obj).some((v) => v === "CORE-SECRETO" || v === "MOD-SECRETO")).toBe(
        false,
      );
    }
  });

  it("propaga los errores de Rust como NexusDatabaseError", async () => {
    const { invoke } = recorder({
      db_claim_core_session: "CORE",
      db_register_module: "TOK",
      db_module_query: () => {
        throw { code: "NAMESPACE_VIOLATION", message: "fuera del espacio" };
      },
    });
    const storage = await (await createTauriBackend(invoke)).storage.forModule("music", []);
    await expect(storage.sql.query("SELECT * FROM otra")).rejects.toMatchObject({
      name: "NexusDatabaseError",
      code: "NAMESPACE_VIOLATION",
    });
  });

  it("si no se puede reclamar la sesión, falla con UNAUTHORIZED", async () => {
    const { invoke } = recorder({
      db_claim_core_session: () => {
        throw { code: "UNAUTHORIZED", message: "ya reclamada" };
      },
    });
    await expect(createTauriBackend(invoke)).rejects.toMatchObject({ code: "UNAUTHORIZED" });
  });

  it("rechaza valores no serializables antes de llamar a Rust", async () => {
    const { invoke, calls } = recorder({ db_claim_core_session: "CORE" });
    const backend = await createTauriBackend(invoke);
    await expect(backend.persistence("config").save(undefined)).rejects.toThrow(/serializable/);
    await expect(backend.settings("music").set("k", () => 1)).rejects.toThrow(/serializable/);
    expect(calls).toHaveLength(1);
  });

  it("persistencia y ajustes usan los ámbitos correctos", async () => {
    const { invoke, calls } = recorder({ db_claim_core_session: "CORE", db_core_kv_get: { a: 1 } });
    const backend = await createTauriBackend(invoke);
    expect(await backend.persistence("config").load()).toEqual({ a: 1 });
    await backend.persistence("dashboard.layout").save({ v: 1 });
    await backend.settings("music").get("volume");
    expect(calls.slice(1).map((c) => [c.cmd, c.args["scope"], c.args["key"]])).toEqual([
      ["db_core_kv_get", "core", "config"],
      ["db_core_kv_set", "core", "dashboard.layout"],
      ["db_core_kv_get", "settings:music", "volume"],
    ]);
  });
});
