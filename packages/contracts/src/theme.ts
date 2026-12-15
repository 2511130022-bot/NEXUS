import { z } from "zod";

const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/, "Color #rrggbb");

export const themeDefinitionSchema = z.object({
  id: z.string().regex(/^[a-z][a-z0-9-]*$/),
  name: z.string().min(1),
  version: z.number().int().positive().default(1),
  mode: z.enum(["dark", "light"]),
  colors: z.object({
    background: hex,
    surface: hex,
    surfaceElevated: hex,
    border: hex,
    text: hex,
    textMuted: hex,
    accent: hex,
    accentContrast: hex,
    success: hex,
    warning: hex,
    danger: hex,
  }),
  /** Fondo ambiental: capas de luz radiales sobre el color base. */
  ambient: z
    .array(
      z.object({
        color: hex,
        /** 0..1 */
        opacity: z.number().min(0).max(1),
        /** Posición en % del viewport. */
        x: z.number().min(0).max(100),
        y: z.number().min(0).max(100),
        /** Radio en % del viewport. */
        size: z.number().min(10).max(150),
      }),
    )
    .max(4)
    .default([]),
  effects: z.object({
    /** px */
    blur: z.number().min(0).max(40),
    surfaceOpacity: z.number().min(0.3).max(1),
    borderOpacity: z.number().min(0).max(1),
  }),
  radius: z.object({
    sm: z.number().min(0),
    md: z.number().min(0),
    lg: z.number().min(0),
    pill: z.number().min(0).default(999),
  }),
  typography: z.object({
    fontSans: z.string().min(1),
    fontMono: z.string().min(1),
  }),
  motion: z.object({
    /** ms */
    fast: z.number().min(0),
    base: z.number().min(0),
    easing: z.string().min(1),
  }),
});

export type ThemeDefinition = z.output<typeof themeDefinitionSchema>;
export type ThemeDefinitionInput = z.input<typeof themeDefinitionSchema>;
