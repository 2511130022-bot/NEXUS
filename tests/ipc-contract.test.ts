import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (p: string) => readFileSync(path.join(root, p), "utf8");
const names = (text: string, re: RegExp) =>
  [...text.matchAll(re)].map((m) => m[1] as string).sort();

/**
 * Los comandos de base de datos viven en cinco sitios que deben coincidir. Si alguien añade uno y
 * olvida un sitio, esta prueba falla antes de que lo haga la aplicación en Windows.
 */
describe("consistencia de los comandos db_*", () => {
  const handler = names(read("apps/nexus/src-tauri/src/lib.rs"), /db_commands::(db_\w+)/g);
  const manifest = names(read("apps/nexus/src-tauri/build.rs"), /"(db_\w+)"/g);
  const dispatch = names(
    read("crates/nexus-db/src/ipc.rs").split("pub const COMMANDS")[1]!.split("];")[0]!,
    /"(db_\w+)"/g,
  );
  const functions = names(
    read("apps/nexus/src-tauri/src/db_commands.rs"),
    /pub async fn (db_\w+)/g,
  );
  const capability = JSON.parse(read("apps/nexus/src-tauri/capabilities/default.json")) as {
    permissions: string[];
  };
  const allowed = capability.permissions
    .filter((p) => p.startsWith("allow-db-"))
    .map((p) => p.slice("allow-".length).replaceAll("-", "_"))
    .sort();
  const client = [...new Set(names(read("packages/database/src/tauri-backend.ts"), /"(db_\w+)"/g))];

  it("hay comandos", () => expect(handler.length).toBeGreaterThanOrEqual(10));
  it("generate_handler = build.rs = funciones = ipc.rs = permisos", () => {
    expect(manifest).toEqual(handler);
    expect(functions).toEqual(handler);
    expect(dispatch).toEqual(handler);
    expect(allowed).toEqual(handler);
  });
  it("el cliente TypeScript solo usa comandos existentes", () => {
    for (const cmd of client) expect(handler).toContain(cmd);
    expect(client.sort()).toEqual(handler);
  });
});
