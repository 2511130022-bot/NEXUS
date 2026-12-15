import type { NexusConfig, ThemeDefinition } from "@nexus/contracts";
import { hexToRgb } from "./color";

export type AppearanceOverrides = Pick<
  NexusConfig["appearance"],
  "accent" | "blur" | "surfaceOpacity" | "reduceMotion" | "density"
>;

function rgb(hex: string): string {
  return hexToRgb(hex).join(" ");
}

function ambientBackground(theme: ThemeDefinition): string {
  const layers = theme.ambient.map((a) => {
    const [r, g, b] = hexToRgb(a.color);
    return `radial-gradient(circle at ${a.x}% ${a.y}%, rgb(${r} ${g} ${b} / ${a.opacity}) 0%, transparent ${a.size}%)`;
  });
  return [...layers, theme.colors.background].join(", ");
}

/**
 * Convierte un tema + preferencias del usuario en variables CSS `--nx-*`.
 * Los módulos solo deben consumir estas variables, nunca colores literales.
 */
export function themeToCssVariables(
  theme: ThemeDefinition,
  overrides?: Partial<AppearanceOverrides>,
): Record<string, string> {
  const accent = overrides?.accent ?? theme.colors.accent;
  const blurFactor = overrides?.blur ?? 1;
  const opacity = overrides?.surfaceOpacity ?? theme.effects.surfaceOpacity;
  const reduce = overrides?.reduceMotion ?? false;
  const compact = overrides?.density === "compact";
  const c = theme.colors;

  return {
    "--nx-color-background": c.background,
    "--nx-color-surface": `rgb(${rgb(c.surface)} / ${opacity})`,
    "--nx-color-surface-solid": c.surface,
    "--nx-color-surface-elevated": `rgb(${rgb(c.surfaceElevated)} / ${Math.min(1, opacity + 0.15)})`,
    "--nx-color-border": `rgb(${rgb(c.border)} / ${theme.effects.borderOpacity})`,
    "--nx-color-text": c.text,
    "--nx-color-text-muted": c.textMuted,
    "--nx-color-accent": accent,
    "--nx-color-accent-rgb": rgb(accent),
    "--nx-color-accent-contrast": c.accentContrast,
    "--nx-color-success": c.success,
    "--nx-color-warning": c.warning,
    "--nx-color-danger": c.danger,
    "--nx-ambient": ambientBackground(theme),
    "--nx-blur": `${Math.round(theme.effects.blur * blurFactor)}px`,
    "--nx-radius-sm": `${theme.radius.sm}px`,
    "--nx-radius-md": `${theme.radius.md}px`,
    "--nx-radius-lg": `${theme.radius.lg}px`,
    "--nx-radius-pill": `${theme.radius.pill}px`,
    "--nx-font-sans": theme.typography.fontSans,
    "--nx-font-mono": theme.typography.fontMono,
    "--nx-motion-fast": reduce ? "0ms" : `${theme.motion.fast}ms`,
    "--nx-motion-base": reduce ? "0ms" : `${theme.motion.base}ms`,
    "--nx-motion-easing": theme.motion.easing,
    "--nx-space-unit": compact ? "6px" : "8px",
    "color-scheme": theme.mode,
  };
}

/** Aplica las variables a un elemento (normalmente `document.documentElement`). */
export function applyCssVariables(
  target: { style: { setProperty(name: string, value: string): void }; dataset?: DOMStringMap },
  vars: Record<string, string>,
  themeId?: string,
): void {
  for (const [k, v] of Object.entries(vars)) target.style.setProperty(k, v);
  if (themeId && target.dataset) target.dataset["nexusTheme"] = themeId;
}
