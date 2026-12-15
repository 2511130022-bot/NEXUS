import {
  ConfigStore,
  CoreEventBus,
  ModuleManager,
  consoleSink,
  createCapabilities,
  createDefaultPolicy,
  createLogger,
  createMemoryPersistence,
  createMemorySink,
  type ModuleStorageProvider,
} from "@nexus/core";
import { createThemeRegistry } from "@nexus/theme-engine";
import { detectPlatform } from "./platform";

/**
 * Compone el Core. Pendiente (ver docs/adr/0003): el proveedor de almacenamiento SQLite real
 * y la persistencia de configuración dependen del host Rust. Hasta entonces los módulos no
 * reciben almacenamiento y la configuración vive solo durante la sesión.
 */
const unavailableStorage: ModuleStorageProvider = {
  forModule: async () => {
    throw new Error("El almacenamiento SQLite aún no está conectado al host Rust");
  },
};

export async function createRuntime() {
  const logs = createMemorySink();
  const logger = createLogger(
    "nexus",
    [consoleSink, logs.sink],
    import.meta.env.DEV ? "debug" : "info",
  );
  const events = new CoreEventBus(logger);
  const capabilities = createCapabilities(detectPlatform());
  const config = await ConfigStore.create(createMemoryPersistence(), { events, logger });
  const themes = createThemeRegistry();
  const modules = new ModuleManager({
    capabilities,
    events,
    logger,
    policy: createDefaultPolicy(),
    storage: unavailableStorage,
    settings: () => ({
      get: async () => undefined,
      set: async () => {
        throw new Error("Ajustes de módulo no disponibles hasta conectar SQLite");
      },
    }),
  });
  await modules.initializeAll();
  return { logger, logs, events, capabilities, config, themes, modules };
}

export type Runtime = Awaited<ReturnType<typeof createRuntime>>;
