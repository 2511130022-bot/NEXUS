import { applyCssVariables, themeToCssVariables } from "@nexus/theme-engine";
import type { Runtime } from "./runtime";

/** Aplica el tema y las preferencias ahora y cada vez que cambian (fuera de React: sin parpadeo inicial). */
export function bindAppearance(runtime: Runtime): () => void {
  const apply = () => {
    const { appearance } = runtime.config.get();
    const theme = runtime.themes.resolve(appearance.themeId);
    applyCssVariables(document.documentElement, themeToCssVariables(theme, appearance), theme.id);
  };
  apply();
  return runtime.config.subscribe(apply);
}
