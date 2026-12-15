import {
  CORE_EVENTS,
  eventTypeSchema,
  type NexusEvent,
  type NexusEventBus,
  type NexusEventHandler,
  type NexusLogger,
  type NexusPermissions,
  type Unsubscribe,
} from "@nexus/contracts";

export class EventPublishError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "EventPublishError";
  }
}

const PATTERN = /^[a-z][a-z0-9-]*(\.[a-z][a-z0-9-]*)*\.\*$/;

function matches(pattern: string, type: string): boolean {
  return pattern.endsWith(".*") ? type.startsWith(pattern.slice(0, -1)) : pattern === type;
}

/** Bus de eventos del Core. Los errores de un manejador se aíslan y se registran. */
export class CoreEventBus implements NexusEventBus {
  private readonly handlers = new Map<string, Set<NexusEventHandler>>();

  constructor(
    private readonly logger: NexusLogger,
    private readonly now: () => Date = () => new Date(),
  ) {}

  /** Publicación del Core (origen `core`). */
  publish<T = unknown>(type: string, payload: T): void {
    this.dispatch("core", type, payload);
  }

  subscribe<T = unknown>(pattern: string, handler: NexusEventHandler<T>): Unsubscribe {
    if (!PATTERN.test(pattern) && !eventTypeSchema.safeParse(pattern).success) {
      throw new EventPublishError(`Patrón de evento inválido: "${pattern}"`);
    }
    const set = this.handlers.get(pattern) ?? new Set();
    set.add(handler as NexusEventHandler);
    this.handlers.set(pattern, set);
    return () => {
      set.delete(handler as NexusEventHandler);
      if (set.size === 0) this.handlers.delete(pattern);
    };
  }

  /** Vista restringida para un módulo: solo publica lo declarado y exige permisos. */
  forModule(
    moduleId: string,
    publishes: readonly string[],
    permissions: NexusPermissions,
  ): NexusEventBus {
    return {
      publish: (type, payload) => {
        permissions.require("events.publish");
        if (!publishes.includes(type)) {
          throw new EventPublishError(
            `El módulo "${moduleId}" no declara el evento "${type}" en su manifiesto`,
          );
        }
        this.dispatch(moduleId, type, payload);
      },
      subscribe: (pattern, handler) => {
        permissions.require("events.subscribe");
        return this.subscribe(pattern, handler);
      },
    };
  }

  private dispatch(source: string, type: string, payload: unknown): void {
    if (!eventTypeSchema.safeParse(type).success) {
      throw new EventPublishError(`Tipo de evento inválido: "${type}"`);
    }
    if (type.startsWith("core.") && source !== "core") {
      throw new EventPublishError(`Solo el Core puede publicar "${type}"`);
    }
    const event: NexusEvent = { type, source, timestamp: this.now().toISOString(), payload };
    for (const [pattern, set] of this.handlers) {
      if (!matches(pattern, type)) continue;
      for (const handler of [...set]) {
        try {
          const result: unknown = handler(event);
          if (result instanceof Promise) {
            result.catch((err: unknown) =>
              this.logger.error(`Manejador asíncrono falló en "${type}"`, err),
            );
          }
        } catch (err) {
          this.logger.error(`Manejador falló en "${type}"`, err);
        }
      }
    }
  }
}

export { CORE_EVENTS };
