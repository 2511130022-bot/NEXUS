import { z } from "zod";

export const appearanceConfigSchema = z.object({
  themeId: z.string().default("nexus-night"),
  /** Sobrescribe el acento del tema (#rrggbb). */
  accent: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/)
    .nullable()
    .default(null),
  /** Multiplicador 0..1 del desenfoque del tema. */
  blur: z.number().min(0).max(1).default(1),
  /** Opacidad de superficies de vidrio, 0.3..1. */
  surfaceOpacity: z.number().min(0.3).max(1).default(0.6),
  reduceMotion: z.boolean().default(false),
  density: z.enum(["comfortable", "compact"]).default("comfortable"),
});

export const nexusConfigSchema = z.object({
  general: z.object({ locale: z.string().default("es") }).default({ locale: "es" }),
  appearance: appearanceConfigSchema.default(appearanceConfigSchema.parse({})),
  privacy: z
    .object({
      /** Mantener falso mientras el usuario no active proveedores online de forma explícita. */
      allowOnlineProviders: z.boolean().default(false),
    })
    .default({ allowOnlineProviders: false }),
});

export type NexusConfig = z.output<typeof nexusConfigSchema>;
export type NexusConfigInput = z.input<typeof nexusConfigSchema>;

/** Ajustes propios de un módulo (JSON). El módulo valida con su propio esquema Zod. */
export interface NexusModuleSettings {
  get<T = unknown>(key: string): Promise<T | undefined>;
  set(key: string, value: unknown): Promise<void>;
}
