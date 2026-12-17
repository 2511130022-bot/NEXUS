import {
  CORE_EVENTS,
  PermissionDeniedError,
  isContractsVersionCompatible,
  nexusModuleManifestSchema,
  widgetDefinitionSchema,
  type NexusCapabilities,
  type NexusLogger,
  type NexusModule,
  type NexusModuleContext,
  type NexusModuleSettings,
  type NexusModuleState,
  type NexusModuleStorage,
  type NexusPermission,
  type ModuleMigration,
  type ParsedModuleManifest,
  type ParsedWidgetDefinition,
} from "@nexus/contracts";
import type { CoreEventBus } from "./event-bus";
import { createPermissions, type PermissionPolicy } from "./permissions";

/** Implementado por @nexus/database; el Core solo conoce esta interfaz. */
export interface ModuleStorageProvider {
  forModule(moduleId: string, migrations: readonly ModuleMigration[]): Promise<NexusModuleStorage>;
}

export interface ModuleManagerOptions {
  capabilities: NexusCapabilities;
  events: CoreEventBus;
  logger: NexusLogger;
  policy: PermissionPolicy;
  storage: ModuleStorageProvider;
  settings: (moduleId: string) => NexusModuleSettings;
}

export interface ModuleRecord {
  readonly id: string;
  readonly manifest: ParsedModuleManifest;
  readonly widgets: readonly ParsedWidgetDefinition[];
  readonly state: NexusModuleState;
  readonly reason?: string;
  readonly granted: readonly NexusPermission[];
  readonly denied: readonly NexusPermission[];
}

export class ModuleRegistrationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ModuleRegistrationError";
  }
}

const RESERVED_IDS = new Set(["core", "nexus"]);

interface Entry {
  module: NexusModule;
  manifest: ParsedModuleManifest;
  widgets: ParsedWidgetDefinition[];
  state: NexusModuleState;
  reason: string | undefined;
  granted: NexusPermission[];
  denied: NexusPermission[];
}

function message(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function deniedStorage(moduleId: string): NexusModuleStorage {
  const fail = (): never => {
    throw new PermissionDeniedError(moduleId, "storage.own");
  };
  return {
    kv: { get: fail, set: fail, delete: fail, keys: fail },
    sql: { execute: fail, query: fail },
  };
}

export class ModuleManager {
  private readonly entries = new Map<string, Entry>();
  private initOrder: string[] = [];
  private version = 0;
  private readonly listeners = new Set<() => void>();

  constructor(private readonly opts: ModuleManagerOptions) {}

  register(module: NexusModule): void {
    const parsed = nexusModuleManifestSchema.safeParse(module.manifest);
    if (!parsed.success) {
      const detail = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
      throw new ModuleRegistrationError(`Manifiesto inválido: ${detail}`);
    }
    const manifest = parsed.data;
    if (RESERVED_IDS.has(manifest.id)) {
      throw new ModuleRegistrationError(`El id "${manifest.id}" está reservado`);
    }
    if (this.entries.has(manifest.id)) {
      throw new ModuleRegistrationError(`El módulo "${manifest.id}" ya está registrado`);
    }
    const widgets: ParsedWidgetDefinition[] = [];
    for (const w of module.widgets ?? []) {
      const wp = widgetDefinitionSchema.safeParse(w);
      if (!wp.success) {
        throw new ModuleRegistrationError(
          `Widget inválido en "${manifest.id}": ${wp.error.issues.map((i) => i.message).join("; ")}`,
        );
      }
      if (widgets.some((x) => x.id === wp.data.id)) {
        throw new ModuleRegistrationError(`Widget duplicado "${wp.data.id}" en "${manifest.id}"`);
      }
      widgets.push(wp.data);
    }
    const decision = this.opts.policy.resolve(manifest.id, manifest.permissions);
    this.entries.set(manifest.id, {
      module,
      manifest,
      widgets,
      state: "registered",
      reason: undefined,
      granted: decision.granted,
      denied: decision.denied,
    });
    this.opts.logger.info(`Módulo registrado: ${manifest.id}@${manifest.version}`);
  }

  list(): ModuleRecord[] {
    return [...this.entries.values()].map((e) => this.toRecord(e));
  }

  get(id: string): ModuleRecord | undefined {
    const e = this.entries.get(id);
    return e ? this.toRecord(e) : undefined;
  }

  /** Componentes de UI del módulo (opacos para el Core). */
  getComponents(id: string): Readonly<Record<string, unknown>> {
    return this.entries.get(id)?.module.components ?? {};
  }

  /** Inicializa todos los módulos respetando dependencias. Un fallo no detiene al resto. */
  async initializeAll(): Promise<void> {
    const { order, cyclic } = this.sortByDependencies();
    for (const id of cyclic) {
      this.setState(this.must(id), "unavailable", "Dependencia circular entre módulos");
    }
    for (const id of order) {
      const entry = this.must(id);
      if (entry.state !== "registered") continue;
      const unavailable = this.checkAvailability(entry);
      if (unavailable) {
        this.setState(entry, "unavailable", unavailable);
        continue;
      }
      await this.initOne(entry);
    }
    this.initOrder = order;
  }

  async activate(id: string): Promise<void> {
    const entry = this.must(id);
    if (entry.state !== "ready" && entry.state !== "suspended") {
      throw new Error(`No se puede activar "${id}" desde el estado "${entry.state}"`);
    }
    try {
      await entry.module.activate?.();
      this.setState(entry, "active");
    } catch (err) {
      this.fail(entry, err);
    }
  }

  async suspend(id: string): Promise<void> {
    const entry = this.must(id);
    if (entry.state !== "active") return;
    try {
      await entry.module.suspend?.();
      this.setState(entry, "suspended");
    } catch (err) {
      this.fail(entry, err);
    }
  }

  /** Cierra los módulos en orden inverso al de inicialización. */
  async disposeAll(): Promise<void> {
    for (const id of [...this.initOrder].reverse()) {
      const entry = this.must(id);
      if (entry.state === "active") await this.suspend(id);
      if (entry.state === "ready" || entry.state === "suspended" || entry.state === "failed") {
        try {
          await entry.module.dispose?.();
        } catch (err) {
          this.opts.logger.error(`Error al liberar "${id}"`, err);
        }
        this.setState(entry, "disposed");
      }
    }
  }

  /** Avisa de cualquier cambio de estado de un módulo (útil para `useSyncExternalStore`). */
  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** Contador que crece con cada cambio; sirve como instantánea estable. */
  snapshot(): number {
    return this.version;
  }

  // ---- internos ----

  private async initOne(entry: Entry): Promise<void> {
    const { manifest } = entry;
    this.setState(entry, "initializing");
    try {
      const permissions = createPermissions(manifest.id, entry.granted);
      const storage = permissions.has("storage.own")
        ? await this.opts.storage.forModule(manifest.id, entry.module.migrations ?? [])
        : deniedStorage(manifest.id);
      const context: NexusModuleContext = {
        moduleId: manifest.id,
        platform: this.opts.capabilities.platform,
        capabilities: this.opts.capabilities,
        permissions,
        logger: this.opts.logger.child(manifest.id),
        events: this.opts.events.forModule(manifest.id, manifest.publishes, permissions),
        storage,
        settings: this.opts.settings(manifest.id),
      };
      await entry.module.init(context);
      this.setState(entry, "ready");
    } catch (err) {
      this.fail(entry, err);
    }
  }

  private checkAvailability(entry: Entry): string | undefined {
    const m = entry.manifest;
    if (!isContractsVersionCompatible(m.contractsVersion)) {
      return `Contratos incompatibles (módulo ${m.contractsVersion})`;
    }
    if (!m.platforms.includes(this.opts.capabilities.platform)) {
      return `No soporta la plataforma ${this.opts.capabilities.platform}`;
    }
    const missing = m.requiredCapabilities.filter((c) => !this.opts.capabilities.has(c));
    if (missing.length > 0) return `Capacidades no disponibles: ${missing.join(", ")}`;
    for (const dep of m.dependsOn) {
      const d = this.entries.get(dep);
      if (!d) return `Falta la dependencia "${dep}"`;
      if (d.state !== "ready" && d.state !== "active")
        return `La dependencia "${dep}" no está disponible`;
    }
    return undefined;
  }

  private sortByDependencies(): { order: string[]; cyclic: string[] } {
    const order: string[] = [];
    const visiting = new Set<string>();
    const done = new Set<string>();
    const cyclic = new Set<string>();
    const visit = (id: string): void => {
      if (done.has(id)) return;
      if (visiting.has(id)) {
        visiting.forEach((v) => cyclic.add(v));
        return;
      }
      const e = this.entries.get(id);
      if (!e) return;
      visiting.add(id);
      e.manifest.dependsOn.forEach(visit);
      visiting.delete(id);
      done.add(id);
      order.push(id);
    };
    [...this.entries.keys()].forEach(visit);
    return { order: order.filter((id) => !cyclic.has(id)), cyclic: [...cyclic] };
  }

  private fail(entry: Entry, err: unknown): void {
    this.opts.logger.error(`El módulo "${entry.manifest.id}" falló`, err);
    this.setState(entry, "failed", message(err));
  }

  private setState(entry: Entry, state: NexusModuleState, reason?: string): void {
    const previous = entry.state;
    entry.state = state;
    entry.reason = reason;
    this.opts.events.publish(CORE_EVENTS.moduleStateChanged, {
      moduleId: entry.manifest.id,
      previous,
      state,
      ...(reason === undefined ? {} : { reason }),
    });
    this.version++;
    for (const l of [...this.listeners]) {
      try {
        l();
      } catch (err) {
        this.opts.logger.error("Un observador del ModuleManager falló", err);
      }
    }
  }

  private must(id: string): Entry {
    const e = this.entries.get(id);
    if (!e) throw new Error(`Módulo desconocido: "${id}"`);
    return e;
  }

  private toRecord(e: Entry): ModuleRecord {
    return {
      id: e.manifest.id,
      manifest: e.manifest,
      widgets: e.widgets,
      state: e.state,
      ...(e.reason === undefined ? {} : { reason: e.reason }),
      granted: e.granted,
      denied: e.denied,
    };
  }
}
