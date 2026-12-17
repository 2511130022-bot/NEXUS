import type { NexusModule, NexusModuleStorage } from "@nexus/contracts";
import {
  CoreEventBus,
  ModuleManager,
  createCapabilities,
  createDefaultPolicy,
  createLogger,
  createMemorySink,
} from "../src";

export function makeManager(platform: "windows" | "android" = "windows") {
  const mem = createMemorySink();
  const logger = createLogger("test", [mem.sink], "debug");
  const events = new CoreEventBus(logger);
  const stub: NexusModuleStorage = {
    kv: {
      get: async () => undefined,
      set: async () => {},
      delete: async () => {},
      keys: async () => [],
    },
    sql: { execute: async () => ({ changes: 0 }), query: async () => [] },
  };
  const capabilities = createCapabilities(platform);
  const manager = new ModuleManager({
    capabilities,
    events,
    logger,
    policy: createDefaultPolicy(),
    storage: { forModule: async () => stub },
    settings: () => ({ get: async () => undefined, set: async () => {} }),
  });
  return { manager, events, logger, capabilities, mem };
}

/** Módulos de prueba: solo existen dentro de las pruebas, nunca en la aplicación. */
export function stubModule(id: string, extra: Partial<NexusModule> = {}): NexusModule {
  return {
    manifest: {
      id,
      name: id.toUpperCase(),
      version: "1.0.0",
      contractsVersion: "0.1.0",
      permissions: ["storage.own"],
    },
    init: () => {},
    ...extra,
  };
}

export const size = (w: number, h: number) => ({ w, h });
