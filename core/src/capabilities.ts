import type { NexusCapabilities, NexusCapability, NexusPlatform } from "@nexus/contracts";
import { NEXUS_CAPABILITIES } from "@nexus/contracts";

/**
 * Valores iniciales y conservadores por plataforma. La detección real en tiempo de ejecución
 * (Tauri) debe sustituirlos mediante `overrides`. Android/iOS no asumen acceso total al sistema
 * de archivos ni atajos globales; `audio.background` en iOS requiere verificación posterior.
 */
export const PLATFORM_DEFAULTS: Record<NexusPlatform, readonly NexusCapability[]> = {
  windows: NEXUS_CAPABILITIES,
  android: ["filesystem.picker", "audio.playback", "audio.background", "notifications", "network"],
  ios: ["filesystem.picker", "audio.playback", "notifications", "network"],
  web: ["filesystem.picker", "audio.playback", "notifications", "network"],
};

export function createCapabilities(
  platform: NexusPlatform,
  overrides: { add?: readonly NexusCapability[]; remove?: readonly NexusCapability[] } = {},
): NexusCapabilities {
  const set = new Set<NexusCapability>(PLATFORM_DEFAULTS[platform]);
  overrides.add?.forEach((c) => set.add(c));
  overrides.remove?.forEach((c) => set.delete(c));
  return { platform, has: (c) => set.has(c), list: () => [...set] };
}
