import { themeDefinitionSchema, type ThemeDefinition } from "@nexus/contracts";
import { BUILTIN_THEMES } from "./builtin-themes";

export interface ThemeRegistry {
  register(theme: unknown): ThemeDefinition;
  get(id: string): ThemeDefinition | undefined;
  /** Devuelve el tema pedido o el primero disponible si ya no existe. */
  resolve(id: string): ThemeDefinition;
  list(): ThemeDefinition[];
}

export function createThemeRegistry(
  initial: readonly ThemeDefinition[] = BUILTIN_THEMES,
): ThemeRegistry {
  const themes = new Map<string, ThemeDefinition>();
  const registry: ThemeRegistry = {
    register(theme) {
      const parsed = themeDefinitionSchema.parse(theme);
      themes.set(parsed.id, parsed);
      return parsed;
    },
    get: (id) => themes.get(id),
    resolve(id) {
      const found = themes.get(id) ?? themes.values().next().value;
      if (!found) throw new Error("No hay temas registrados");
      return found;
    },
    list: () => [...themes.values()],
  };
  initial.forEach((t) => registry.register(t));
  return registry;
}
