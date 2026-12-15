import { themeDefinitionSchema, type ThemeDefinition } from "@nexus/contracts";

const shared = {
  radius: { sm: 8, md: 14, lg: 22, pill: 999 },
  typography: {
    fontSans: '"Inter", "Segoe UI", system-ui, -apple-system, Roboto, sans-serif',
    fontMono: '"JetBrains Mono", "Cascadia Code", Consolas, monospace',
  },
  motion: { fast: 140, base: 280, easing: "cubic-bezier(0.22, 1, 0.36, 1)" },
} as const;

export const nexusNight: ThemeDefinition = themeDefinitionSchema.parse({
  id: "nexus-night",
  name: "Nexus Night",
  mode: "dark",
  colors: {
    background: "#0a1216",
    surface: "#12222a",
    surfaceElevated: "#1a303a",
    border: "#7fb7c9",
    text: "#e8f1f4",
    textMuted: "#9fb3ba",
    accent: "#5cc8e0",
    accentContrast: "#06161b",
    success: "#5fd39a",
    warning: "#f0b95a",
    danger: "#f07a7a",
  },
  ambient: [
    { color: "#2f8fa8", opacity: 0.45, x: 85, y: 5, size: 70 },
    { color: "#0e4c5c", opacity: 0.35, x: 10, y: 90, size: 60 },
  ],
  effects: { blur: 22, surfaceOpacity: 0.6, borderOpacity: 0.18 },
  ...shared,
});

export const nexusDusk: ThemeDefinition = themeDefinitionSchema.parse({
  id: "nexus-dusk",
  name: "Nexus Dusk",
  mode: "dark",
  colors: {
    background: "#0e0c18",
    surface: "#1a1730",
    surfaceElevated: "#262243",
    border: "#a79ae0",
    text: "#ece9f6",
    textMuted: "#a9a3c2",
    accent: "#f2b04c",
    accentContrast: "#1a1206",
    success: "#6bd6a0",
    warning: "#f2b04c",
    danger: "#f27c8c",
  },
  ambient: [
    { color: "#5b3fd0", opacity: 0.4, x: 15, y: 10, size: 65 },
    { color: "#d9822b", opacity: 0.22, x: 90, y: 85, size: 55 },
  ],
  effects: { blur: 20, surfaceOpacity: 0.62, borderOpacity: 0.16 },
  ...shared,
});

export const nexusDaylight: ThemeDefinition = themeDefinitionSchema.parse({
  id: "nexus-daylight",
  name: "Nexus Daylight",
  mode: "light",
  colors: {
    background: "#f3f6f7",
    surface: "#ffffff",
    surfaceElevated: "#e6eef0",
    border: "#5a7f89",
    text: "#10201f",
    textMuted: "#4a5f63",
    accent: "#0a7c92",
    accentContrast: "#ffffff",
    success: "#1f8a5b",
    warning: "#a8670b",
    danger: "#b73a3a",
  },
  ambient: [{ color: "#7cc7d8", opacity: 0.35, x: 90, y: 0, size: 60 }],
  effects: { blur: 16, surfaceOpacity: 0.72, borderOpacity: 0.28 },
  ...shared,
});

export const BUILTIN_THEMES: readonly ThemeDefinition[] = [nexusNight, nexusDusk, nexusDaylight];
