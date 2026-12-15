import { describe, expect, it } from "vitest";
import { BUILTIN_THEMES, contrastRatio, createThemeRegistry, themeToCssVariables } from "../src";

describe("temas incluidos", () => {
  for (const t of BUILTIN_THEMES) {
    it(`${t.id}: texto y acento cumplen contraste WCAG AA (4.5)`, () => {
      expect(contrastRatio(t.colors.text, t.colors.background)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(t.colors.textMuted, t.colors.background)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(t.colors.accentContrast, t.colors.accent)).toBeGreaterThanOrEqual(4.5);
    });
  }
});

describe("variables CSS", () => {
  const theme = BUILTIN_THEMES[0]!;
  it("genera variables --nx-* y respeta las preferencias", () => {
    const v = themeToCssVariables(theme, {
      accent: "#ff0000",
      blur: 0.5,
      surfaceOpacity: 0.9,
      reduceMotion: true,
    });
    expect(v["--nx-color-accent"]).toBe("#ff0000");
    expect(v["--nx-blur"]).toBe("11px");
    expect(v["--nx-color-surface"]).toContain("/ 0.9");
    expect(v["--nx-motion-base"]).toBe("0ms");
    expect(v["color-scheme"]).toBe("dark");
  });
  it("sin preferencias usa los valores del tema", () => {
    const v = themeToCssVariables(theme);
    expect(v["--nx-color-accent"]).toBe(theme.colors.accent);
    expect(v["--nx-blur"]).toBe("22px");
  });
});

describe("registro", () => {
  it("registra temas nuevos validados y resuelve con respaldo", () => {
    const r = createThemeRegistry();
    expect(r.list()).toHaveLength(3);
    expect(() => r.register({ id: "x" })).toThrow();
    expect(r.resolve("no-existe").id).toBe("nexus-night");
    r.register({ ...BUILTIN_THEMES[0], id: "custom", name: "Custom" });
    expect(r.get("custom")?.name).toBe("Custom");
  });
});
