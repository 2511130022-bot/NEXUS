import { z } from "zod";

export const NEXUS_PLATFORMS = ["windows", "android", "ios", "web"] as const;
export const nexusPlatformSchema = z.enum(NEXUS_PLATFORMS);
export type NexusPlatform = z.infer<typeof nexusPlatformSchema>;

/** Capacidades de la plataforma. No todas existen en móvil: los módulos no deben asumirlas. */
export const NEXUS_CAPABILITIES = [
  "filesystem.full",
  "filesystem.picker",
  "audio.playback",
  "audio.background",
  "notifications",
  "network",
  "window.controls",
  "global-shortcuts",
] as const;

export const nexusCapabilitySchema = z.enum(NEXUS_CAPABILITIES);
export type NexusCapability = z.infer<typeof nexusCapabilitySchema>;

export interface NexusCapabilities {
  readonly platform: NexusPlatform;
  has(capability: NexusCapability): boolean;
  list(): readonly NexusCapability[];
}
