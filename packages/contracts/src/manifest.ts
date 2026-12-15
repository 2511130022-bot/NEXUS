import { z } from "zod";
import { nexusCapabilitySchema, nexusPlatformSchema, NEXUS_PLATFORMS } from "./capabilities";
import { eventTypeSchema } from "./events";
import { nexusPermissionSchema } from "./permissions";

export const semverSchema = z.string().regex(/^\d+\.\d+\.\d+$/, "Usa MAJOR.MINOR.PATCH");

/** Minúsculas, números y guiones simples: `music`, `my-module`. Sin guiones dobles ni finales. */
export const moduleIdSchema = z
  .string()
  .min(2)
  .max(32)
  .regex(/^[a-z][a-z0-9]*(-[a-z0-9]+)*$/, "Id de módulo inválido");

export const nexusModuleManifestSchema = z
  .object({
    id: moduleIdSchema,
    name: z.string().min(1),
    version: semverSchema,
    /** Versión de @nexus/contracts contra la que se escribió el módulo. */
    contractsVersion: semverSchema,
    description: z.string().optional(),
    permissions: z.array(nexusPermissionSchema).default([]),
    requiredCapabilities: z.array(nexusCapabilitySchema).default([]),
    optionalCapabilities: z.array(nexusCapabilitySchema).default([]),
    dependsOn: z.array(moduleIdSchema).default([]),
    platforms: z.array(nexusPlatformSchema).default([...NEXUS_PLATFORMS]),
    /** Eventos que el módulo publica. Deben empezar por `<id>.`. */
    publishes: z.array(eventTypeSchema).default([]),
  })
  .superRefine((m, ctx) => {
    m.publishes.forEach((type, i) => {
      if (!type.startsWith(`${m.id}.`)) {
        ctx.addIssue({
          code: "custom",
          path: ["publishes", i],
          message: `El evento "${type}" debe empezar por "${m.id}."`,
        });
      }
    });
    if (m.dependsOn.includes(m.id)) {
      ctx.addIssue({
        code: "custom",
        path: ["dependsOn"],
        message: "Un módulo no depende de sí mismo",
      });
    }
    if (m.publishes.length > 0 && !m.permissions.includes("events.publish")) {
      ctx.addIssue({
        code: "custom",
        path: ["permissions"],
        message: 'Publicar eventos requiere el permiso "events.publish"',
      });
    }
  });

export type NexusModuleManifest = z.input<typeof nexusModuleManifestSchema>;
export type ParsedModuleManifest = z.output<typeof nexusModuleManifestSchema>;
