import { z } from "zod";

/** Formato `<origen>.<nombre>[.<sub>]`, p. ej. `music.track-changed`. `core.*` está reservado. */
export const eventTypeSchema = z
  .string()
  .regex(
    /^[a-z][a-z0-9]*(-[a-z0-9]+)*(\.[a-z][a-z0-9]*(-[a-z0-9]+)*)+$/,
    "Tipo de evento inválido",
  );

export const nexusEventSchema = z.object({
  type: eventTypeSchema,
  source: z.string().min(1),
  timestamp: z.iso.datetime(),
  payload: z.unknown(),
});

export interface NexusEvent<TPayload = unknown> {
  readonly type: string;
  readonly source: string;
  readonly timestamp: string;
  readonly payload: TPayload;
}

export type NexusEventHandler<TPayload = unknown> = (event: NexusEvent<TPayload>) => void;
export type Unsubscribe = () => void;

/** Patrón exacto (`music.track-changed`) o por prefijo (`music.*`). */
export interface NexusEventBus {
  publish<TPayload = unknown>(type: string, payload: TPayload): void;
  subscribe<TPayload = unknown>(pattern: string, handler: NexusEventHandler<TPayload>): Unsubscribe;
}

/** Eventos emitidos por el Core. Solo el Core puede publicar `core.*`. */
export const CORE_EVENTS = {
  moduleStateChanged: "core.module.state-changed",
  themeChanged: "core.theme.changed",
  configChanged: "core.config.changed",
} as const;
