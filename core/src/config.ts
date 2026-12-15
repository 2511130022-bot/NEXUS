import {
  CORE_EVENTS,
  nexusConfigSchema,
  type NexusConfig,
  type NexusLogger,
} from "@nexus/contracts";
import type { CoreEventBus } from "./event-bus";

export interface ConfigPersistence {
  load(): Promise<unknown>;
  save(config: NexusConfig): Promise<void>;
}

/** Persistencia volátil: válida para pruebas y para desarrollo sin base de datos. */
export function createMemoryPersistence(
  initial?: unknown,
): ConfigPersistence & { saved: () => unknown } {
  let value: unknown = initial;
  return {
    load: async () => value,
    save: async (c) => {
      value = structuredClone(c);
    },
    saved: () => value,
  };
}

type Listener = (config: NexusConfig) => void;

export class ConfigStore {
  private config: NexusConfig;
  private readonly listeners = new Set<Listener>();

  private constructor(
    initial: NexusConfig,
    private readonly persistence: ConfigPersistence,
    private readonly events: CoreEventBus | undefined,
  ) {
    this.config = initial;
  }

  /** Carga y valida; si lo almacenado es inválido, avisa y usa los valores por defecto. */
  static async create(
    persistence: ConfigPersistence,
    options: { events?: CoreEventBus; logger?: NexusLogger } = {},
  ): Promise<ConfigStore> {
    let raw: unknown;
    try {
      raw = await persistence.load();
    } catch (err) {
      options.logger?.error("No se pudo leer la configuración; se usan valores por defecto", err);
    }
    const parsed = nexusConfigSchema.safeParse(raw ?? {});
    if (!parsed.success) {
      options.logger?.warn(
        "Configuración almacenada inválida; se usan valores por defecto",
        parsed.error.issues,
      );
    }
    const config = parsed.success ? parsed.data : nexusConfigSchema.parse({});
    return new ConfigStore(config, persistence, options.events);
  }

  get(): NexusConfig {
    return this.config;
  }

  /** Actualiza una sección completa. Lanza ZodError y conserva el estado previo si no es válida. */
  async set<K extends keyof NexusConfig>(
    section: K,
    patch: Partial<NexusConfig[K]>,
  ): Promise<void> {
    const next = nexusConfigSchema.parse({
      ...this.config,
      [section]: { ...this.config[section], ...patch },
    });
    await this.persistence.save(next);
    this.config = next;
    this.events?.publish(CORE_EVENTS.configChanged, { section });
    for (const l of [...this.listeners]) l(next);
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
}
