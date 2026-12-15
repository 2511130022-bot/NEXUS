import type { NexusCapabilities, NexusPlatform } from "./capabilities";
import type { NexusModuleSettings } from "./config";
import type { NexusEventBus } from "./events";
import type { NexusLogger } from "./logger";
import type { NexusModuleManifest } from "./manifest";
import type { NexusPermissions } from "./permissions";
import type { ModuleMigration, NexusModuleStorage } from "./storage";
import type { WidgetDefinition } from "./widget";

/**
 * Todo lo que un módulo puede tocar del sistema. Los módulos NO importan el Core,
 * ni la base de datos, ni otros módulos: solo reciben este contexto.
 */
export interface NexusModuleContext {
  readonly moduleId: string;
  readonly platform: NexusPlatform;
  readonly capabilities: NexusCapabilities;
  readonly permissions: NexusPermissions;
  readonly logger: NexusLogger;
  /** Publicar solo eventos declarados en el manifiesto; suscribirse requiere "events.subscribe". */
  readonly events: NexusEventBus;
  readonly storage: NexusModuleStorage;
  readonly settings: NexusModuleSettings;
}

export type NexusModuleState =
  | "registered"
  | "initializing"
  | "ready"
  | "active"
  | "suspended"
  | "disposed"
  | "unavailable"
  | "failed";

export interface NexusModule {
  readonly manifest: NexusModuleManifest;
  /** Migraciones del espacio de datos privado del módulo. */
  readonly migrations?: readonly ModuleMigration[];
  /** Widgets que el módulo ofrece al dashboard (datos; el componente vive en `components`). */
  readonly widgets?: readonly WidgetDefinition[];
  /**
   * Componentes de UI por id (widgets, pantalla principal con la clave `screen`).
   * El Core no los interpreta: la aplicación los renderiza con React.
   */
  readonly components?: Readonly<Record<string, unknown>>;

  /** Prepara el módulo (abrir recursos, cargar ajustes). Sin efectos visibles. */
  init(context: NexusModuleContext): void | Promise<void>;
  /** El usuario entra al módulo o este pasa a primer plano. */
  activate?(): void | Promise<void>;
  /** El módulo sale de primer plano; debe liberar lo costoso (timers, subscripciones). */
  suspend?(): void | Promise<void>;
  /** Cierre definitivo: liberar todo. */
  dispose?(): void | Promise<void>;
}
