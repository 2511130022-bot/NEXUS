import type { NexusLogger } from "@nexus/contracts";
import {
  ConfigStore,
  CoreEventBus,
  DashboardStore,
  ModuleManager,
  NavigationController,
  collectAvailableWidgets,
  consoleSink,
  createCapabilities,
  createDefaultPolicy,
  createLogger,
  createMemoryPersistence,
  createMemorySink,
  type ModuleStorageProvider,
} from "@nexus/core";
import { createTauriBackend, type TauriBackend } from "@nexus/database";
import { createThemeRegistry } from "@nexus/theme-engine";
import { CORE_WIDGETS } from "./coreWidgets";
import { detectPlatform } from "./platform";

export type StorageStatus = { kind: "sqlite" } | { kind: "memory"; reason: string };

const unavailableStorage: ModuleStorageProvider = {
  forModule: async () => {
    throw new Error(
      "No hay almacenamiento SQLite disponible (¿ejecutando fuera de la app nativa?)",
    );
  },
};

async function connectBackend(
  logger: NexusLogger,
): Promise<{ backend?: TauriBackend; storage: StorageStatus }> {
  if (!("__TAURI_INTERNALS__" in globalThis)) {
    return {
      storage: { kind: "memory", reason: "Ejecutando en un navegador: sin acceso a SQLite" },
    };
  }
  try {
    const { invoke } = await import("@tauri-apps/api/core");
    return { backend: await createTauriBackend(invoke), storage: { kind: "sqlite" } };
  } catch (err) {
    logger.error("No se pudo conectar con la base de datos; se usa memoria", err);
    return {
      storage: { kind: "memory", reason: err instanceof Error ? err.message : String(err) },
    };
  }
}

/**
 * Compone el Core. Con la app nativa usa SQLite (Rust) para configuración, disposición del dashboard
 * y almacenamiento de módulos; en el navegador usa memoria y lo indica en la interfaz.
 */
export async function createRuntime() {
  const logs = createMemorySink();
  const logger = createLogger(
    "nexus",
    [consoleSink, logs.sink],
    import.meta.env.DEV ? "debug" : "info",
  );
  const events = new CoreEventBus(logger);
  const capabilities = createCapabilities(detectPlatform());
  const { backend, storage } = await connectBackend(logger);

  const config = await ConfigStore.create(
    backend ? backend.persistence("config") : createMemoryPersistence(),
    {
      events,
      logger,
    },
  );
  const themes = createThemeRegistry();

  const modules = new ModuleManager({
    capabilities,
    events,
    logger,
    policy: createDefaultPolicy(),
    storage: backend?.storage ?? unavailableStorage,
    settings: (id) =>
      backend
        ? backend.settings(id)
        : {
            get: async () => undefined,
            set: async () => {
              throw new Error("Ajustes de módulo no disponibles sin SQLite");
            },
          },
  });
  await modules.initializeAll();

  const availableWidgets = () =>
    collectAvailableWidgets(modules.list(), capabilities, CORE_WIDGETS);
  const dashboard = await DashboardStore.create(
    backend ? backend.persistence("dashboard.layout") : createMemoryPersistence(),
    availableWidgets,
    logger,
  );
  modules.subscribe(() => {
    dashboard
      .refresh()
      .catch((err: unknown) => logger.error("No se pudo actualizar el dashboard", err));
  });

  const navigation = new NavigationController({ manager: modules, events, logger });
  return {
    logger,
    logs,
    events,
    capabilities,
    storage,
    config,
    themes,
    modules,
    dashboard,
    navigation,
  };
}

export type Runtime = Awaited<ReturnType<typeof createRuntime>>;
