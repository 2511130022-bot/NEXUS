import { z } from "zod";
import { nexusCapabilitySchema } from "./capabilities";

/** Tamaño en unidades de la rejilla del dashboard (columnas x filas). */
export const widgetSizeSchema = z.object({
  w: z.number().int().min(1).max(4),
  h: z.number().int().min(1).max(4),
});
export type WidgetSize = z.infer<typeof widgetSizeSchema>;

export const widgetDefinitionSchema = z
  .object({
    /** Único dentro del módulo. El id global es `<moduleId>/<id>`. */
    id: z.string().regex(/^[a-z][a-z0-9-]*$/),
    title: z.string().min(1),
    description: z.string().optional(),
    sizes: z.array(widgetSizeSchema).min(1),
    defaultSize: widgetSizeSchema,
    requiredCapabilities: z.array(nexusCapabilitySchema).default([]),
  })
  .refine((w) => w.sizes.some((s) => s.w === w.defaultSize.w && s.h === w.defaultSize.h), {
    message: "defaultSize debe estar incluido en sizes",
    path: ["defaultSize"],
  });

export type WidgetDefinition = z.input<typeof widgetDefinitionSchema>;
export type ParsedWidgetDefinition = z.output<typeof widgetDefinitionSchema>;
