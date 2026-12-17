import { spawn, spawnSync } from "node:child_process";
import { createInterface } from "node:readline";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { InvokeFn } from "../src";

const here = path.dirname(fileURLToPath(import.meta.url));
const crateDir = path.resolve(here, "../../../crates/nexus-db");

/** `true` si hay toolchain de Rust disponible (las pruebas de contrato con Rust se omiten si no). */
export function rustAvailable(): boolean {
  return spawnSync("cargo", ["--version"], { stdio: "ignore" }).status === 0;
}

export function buildHarness(): string {
  const r = spawnSync(
    "cargo",
    [
      "build",
      "--quiet",
      "--bin",
      "nexus-db-harness",
      "--manifest-path",
      path.join(crateDir, "Cargo.toml"),
    ],
    {
      encoding: "utf8",
      timeout: 280_000,
    },
  );
  if (r.status !== 0) throw new Error(`No se pudo compilar el arnés de Rust:\n${r.stderr}`);
  const target = process.env["CARGO_TARGET_DIR"] ?? path.join(crateDir, "target");
  return path.join(
    target,
    "debug",
    process.platform === "win32" ? "nexus-db-harness.exe" : "nexus-db-harness",
  );
}

export interface Harness {
  invoke: InvokeFn;
  /** Simula la recarga de página del host (invalida todos los tokens). */
  reset(): Promise<void>;
  stop(): void;
}

/** Proceso Rust real que responde como lo harían los comandos de Tauri. */
export function startHarness(binary: string): Harness {
  const child = spawn(binary, [], { stdio: ["pipe", "pipe", "inherit"] });
  const pending = new Map<number, { ok: (v: unknown) => void; err: (e: unknown) => void }>();
  let nextId = 1;
  createInterface({ input: child.stdout }).on("line", (line) => {
    const msg = JSON.parse(line) as { id: number; ok?: unknown; err?: unknown };
    const p = pending.get(msg.id);
    pending.delete(msg.id);
    if (!p) return;
    if ("err" in msg) p.err(msg.err);
    else p.ok(msg.ok);
  });
  const send = (cmd: string, args?: Record<string, unknown>) =>
    new Promise<unknown>((ok, err) => {
      const id = nextId++;
      pending.set(id, { ok, err });
      child.stdin.write(`${JSON.stringify({ id, cmd, args: args ?? {} })}\n`);
    });
  return {
    invoke: (cmd, args) => send(cmd, args),
    reset: async () => void (await send("__reset")),
    stop: () => void child.kill(),
  };
}
