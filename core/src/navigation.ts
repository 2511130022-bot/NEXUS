import type { NexusLogger } from "@nexus/contracts";
import type { CoreEventBus } from "./event-bus";
import type { ModuleManager } from "./module-manager";

export const NAVIGATION_EVENT = "core.navigation.changed";
export const HOME_ID = "home";
export const SETTINGS_ID = "settings";

export interface NavDestination {
  /** `home`, `settings` o `module:<id>`. */
  id: string;
  kind: "home" | "module" | "settings";
  label: string;
  moduleId?: string;
}

export type NavigateResult = { ok: true } | { ok: false; error: string };

const USABLE = new Set(["ready", "active", "suspended"]);

export const moduleDestinationId = (moduleId: string): string => `module:${moduleId}`;

/**
 * Navegación global: decide qué destinos existen y gestiona el ciclo de vida
 * (el módulo que sale se suspende; el que entra se activa). Las navegaciones se serializan.
 */
export class NavigationController {
  private currentId = HOME_ID;
  private queue: Promise<unknown> = Promise.resolve();
  private readonly listeners = new Set<() => void>();

  constructor(
    private readonly deps: { manager: ModuleManager; events: CoreEventBus; logger: NexusLogger },
  ) {
    // Si el módulo actual deja de estar disponible (falla, se libera…), se vuelve al inicio.
    deps.manager.subscribe(() => {
      const id = this.currentModuleId();
      if (id && !USABLE.has(deps.manager.get(id)?.state ?? "")) {
        void this.navigate(HOME_ID);
      }
    });
  }

  current(): string {
    return this.currentId;
  }

  destinations(): NavDestination[] {
    const modules = this.deps.manager
      .list()
      .filter((m) => USABLE.has(m.state))
      .map<NavDestination>((m) => ({
        id: moduleDestinationId(m.id),
        kind: "module",
        label: m.manifest.name,
        moduleId: m.id,
      }));
    return [
      { id: HOME_ID, kind: "home", label: "Inicio" },
      ...modules,
      { id: SETTINGS_ID, kind: "settings", label: "Ajustes" },
    ];
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  navigate(id: string): Promise<NavigateResult> {
    const run = this.queue.then(() => this.doNavigate(id));
    this.queue = run.catch(() => undefined);
    return run;
  }

  private currentModuleId(): string | undefined {
    return this.currentId.startsWith("module:")
      ? this.currentId.slice("module:".length)
      : undefined;
  }

  private async doNavigate(id: string): Promise<NavigateResult> {
    const { manager, logger } = this.deps;
    if (!this.destinations().some((d) => d.id === id)) {
      return { ok: false, error: `Destino no disponible: ${id}` };
    }
    if (id === this.currentId) return { ok: true };

    const previous = this.currentId;
    const prevModule = this.currentModuleId();
    const nextModule = id.startsWith("module:") ? id.slice("module:".length) : undefined;

    if (prevModule && prevModule !== nextModule) await manager.suspend(prevModule);

    if (nextModule) {
      const state = manager.get(nextModule)?.state;
      if (state !== "active") await manager.activate(nextModule);
      if (manager.get(nextModule)?.state !== "active") {
        const reason = manager.get(nextModule)?.reason ?? "no se pudo activar";
        logger.warn(`No se pudo abrir el módulo "${nextModule}": ${reason}`);
        this.setCurrent(HOME_ID, previous);
        return { ok: false, error: `No se pudo abrir el módulo "${nextModule}": ${reason}` };
      }
    }
    this.setCurrent(id, previous);
    return { ok: true };
  }

  private setCurrent(id: string, from: string): void {
    this.currentId = id;
    this.deps.events.publish(NAVIGATION_EVENT, { from, to: id });
    for (const l of [...this.listeners]) l();
  }
}
