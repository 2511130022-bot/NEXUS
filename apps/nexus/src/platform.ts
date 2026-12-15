import type { NexusPlatform } from "@nexus/contracts";

/** Detección provisional por user agent. Se sustituirá por el plugin de OS de Tauri. */
export function detectPlatform(ua: string = navigator.userAgent): NexusPlatform {
  if (/android/i.test(ua)) return "android";
  if (/iphone|ipad|ipod/i.test(ua)) return "ios";
  if ("__TAURI_INTERNALS__" in globalThis) return "windows";
  return "web";
}
