import { describe, expect, it } from "vitest";
import {
  isContractsVersionCompatible,
  nexusConfigSchema,
  nexusModuleManifestSchema,
  themeDefinitionSchema,
  widgetDefinitionSchema,
} from "../src";

const base = { id: "music", name: "Music", version: "1.0.0", contractsVersion: "0.1.0" };

describe("manifest", () => {
  it("aplica valores por defecto", () => {
    const m = nexusModuleManifestSchema.parse(base);
    expect(m.permissions).toEqual([]);
    expect(m.platforms).toContain("android");
  });
  it("rechaza ids inválidos", () => {
    for (const id of ["Music", "a", "mu__sic", "music-", "1music"]) {
      expect(nexusModuleManifestSchema.safeParse({ ...base, id }).success).toBe(false);
    }
  });
  it("exige que los eventos publicados usen el prefijo del módulo y el permiso", () => {
    expect(
      nexusModuleManifestSchema.safeParse({
        ...base,
        permissions: ["events.publish"],
        publishes: ["other.thing"],
      }).success,
    ).toBe(false);
    expect(
      nexusModuleManifestSchema.safeParse({ ...base, publishes: ["music.track-changed"] }).success,
    ).toBe(false);
    expect(
      nexusModuleManifestSchema.safeParse({
        ...base,
        permissions: ["events.publish"],
        publishes: ["music.track-changed"],
      }).success,
    ).toBe(true);
  });
  it("rechaza autodependencia", () => {
    expect(nexusModuleManifestSchema.safeParse({ ...base, dependsOn: ["music"] }).success).toBe(
      false,
    );
  });
});

describe("versión de contratos", () => {
  it("en 0.x exige el mismo minor", () => {
    expect(isContractsVersionCompatible("0.1.5", "0.1.0")).toBe(true);
    expect(isContractsVersionCompatible("0.2.0", "0.1.0")).toBe(false);
    expect(isContractsVersionCompatible("1.0.0", "0.1.0")).toBe(false);
    expect(isContractsVersionCompatible("basura", "0.1.0")).toBe(false);
  });
  it("desde 1.x acepta minors anteriores", () => {
    expect(isContractsVersionCompatible("1.1.0", "1.3.0")).toBe(true);
    expect(isContractsVersionCompatible("1.4.0", "1.3.0")).toBe(false);
  });
});

describe("widget, config y tema", () => {
  it("defaultSize debe estar en sizes", () => {
    const w = {
      id: "recent",
      title: "Recientes",
      sizes: [{ w: 2, h: 1 }],
      defaultSize: { w: 1, h: 1 },
    };
    expect(widgetDefinitionSchema.safeParse(w).success).toBe(false);
    expect(widgetDefinitionSchema.safeParse({ ...w, defaultSize: { w: 2, h: 1 } }).success).toBe(
      true,
    );
  });
  it("la configuración vacía produce valores por defecto privados", () => {
    const c = nexusConfigSchema.parse({});
    expect(c.privacy.allowOnlineProviders).toBe(false);
    expect(c.appearance.themeId).toBe("nexus-night");
  });
  it("rechaza opacidad fuera de rango", () => {
    expect(nexusConfigSchema.safeParse({ appearance: { surfaceOpacity: 0.1 } }).success).toBe(
      false,
    );
  });
  it("rechaza colores que no son #rrggbb", () => {
    expect(themeDefinitionSchema.safeParse({ id: "x", name: "x", mode: "dark" }).success).toBe(
      false,
    );
  });
});
