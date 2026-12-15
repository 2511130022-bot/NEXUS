import { PermissionDeniedError, type NexusModule, type NexusModuleStorage } from "@nexus/contracts";
import { describe, expect, it, vi } from "vitest";
import {
  ConfigStore,
  CoreEventBus,
  ModuleManager,
  ModuleRegistrationError,
  createCapabilities,
  createDefaultPolicy,
  createLogger,
  createMemoryPersistence,
  createMemorySink,
  createPermissions,
  type ModuleStorageProvider,
} from "../src";

function setup(platform: "windows" | "android" = "windows") {
  const mem = createMemorySink();
  const logger = createLogger("nexus", [mem.sink], "debug");
  const events = new CoreEventBus(logger);
  const stub: NexusModuleStorage = {
    kv: {
      get: async () => undefined,
      set: async () => {},
      delete: async () => {},
      keys: async () => [],
    },
    sql: { execute: async () => ({ changes: 0 }), query: async () => [] },
  };
  const storage: ModuleStorageProvider = { forModule: vi.fn(async () => stub) };
  const manager = new ModuleManager({
    capabilities: createCapabilities(platform),
    events,
    logger,
    policy: createDefaultPolicy(),
    storage,
    settings: () => ({ get: async () => undefined, set: async () => {} }),
  });
  return { manager, events, mem, storage };
}

const mod = (
  id: string,
  extra: Partial<NexusModule["manifest"]> = {},
  hooks: Partial<NexusModule> = {},
): NexusModule => ({
  manifest: {
    id,
    name: id,
    version: "1.0.0",
    contractsVersion: "0.1.0",
    permissions: ["storage.own"],
    ...extra,
  },
  init: () => {},
  ...hooks,
});

describe("EventBus", () => {
  it("entrega por patrón exacto y por prefijo, y aísla errores de manejadores", () => {
    const { events, mem } = setup();
    const exact = vi.fn();
    const prefix = vi.fn();
    events.subscribe("core.theme.changed", exact);
    events.subscribe("core.*", prefix);
    events.subscribe("core.*", () => {
      throw new Error("boom");
    });
    events.publish("core.theme.changed", { id: "x" });
    expect(exact).toHaveBeenCalledOnce();
    expect(prefix).toHaveBeenCalledOnce();
    expect(mem.entries().some((e) => e.level === "error")).toBe(true);
  });
  it("cancela suscripciones", () => {
    const { events } = setup();
    const h = vi.fn();
    const off = events.subscribe("core.config.changed", h);
    off();
    events.publish("core.config.changed", {});
    expect(h).not.toHaveBeenCalled();
  });
  it("un módulo solo publica eventos declarados y con permiso", () => {
    const { events } = setup();
    const ok = events.forModule(
      "music",
      ["music.played"],
      createPermissions("music", ["events.publish", "events.subscribe"]),
    );
    expect(() => ok.publish("music.played", 1)).not.toThrow();
    expect(() => ok.publish("music.other", 1)).toThrow(/no declara/);
    expect(() => ok.publish("core.config.changed", 1)).toThrow();
    const noPerm = events.forModule("music", ["music.played"], createPermissions("music", []));
    expect(() => noPerm.publish("music.played", 1)).toThrow(PermissionDeniedError);
    expect(() => noPerm.subscribe("music.*", () => {})).toThrow(PermissionDeniedError);
  });
});

describe("permisos", () => {
  it("deniega por defecto los permisos restringidos", () => {
    const p = createDefaultPolicy();
    const r = p.resolve("music", ["storage.own", "network", "ai.online"]);
    expect(r.granted).toEqual(["storage.own"]);
    expect(r.denied).toEqual(["network", "ai.online"]);
  });
  it("concede restringidos solo si el usuario los aprobó", () => {
    const p = createDefaultPolicy({ music: ["network"] });
    expect(p.resolve("music", ["network"]).granted).toEqual(["network"]);
    expect(p.resolve("other", ["network"]).denied).toEqual(["network"]);
  });
});

describe("capacidades", () => {
  it("Android no asume acceso total a archivos ni atajos globales", () => {
    const c = createCapabilities("android");
    expect(c.has("filesystem.full")).toBe(false);
    expect(c.has("global-shortcuts")).toBe(false);
    expect(createCapabilities("windows").has("filesystem.full")).toBe(true);
  });
});

describe("ConfigStore", () => {
  it("valida, persiste y notifica", async () => {
    const p = createMemoryPersistence();
    const store = await ConfigStore.create(p);
    const seen = vi.fn();
    store.subscribe(seen);
    await store.set("appearance", { themeId: "nexus-dusk" });
    expect(store.get().appearance.themeId).toBe("nexus-dusk");
    expect(seen).toHaveBeenCalledOnce();
    expect((p.saved() as { appearance: { themeId: string } }).appearance.themeId).toBe(
      "nexus-dusk",
    );
  });
  it("rechaza valores inválidos sin cambiar el estado", async () => {
    const store = await ConfigStore.create(createMemoryPersistence());
    await expect(store.set("appearance", { surfaceOpacity: 5 })).rejects.toThrow();
    expect(store.get().appearance.surfaceOpacity).toBe(0.6);
  });
  it("usa valores por defecto si lo guardado está corrupto", async () => {
    const store = await ConfigStore.create(
      createMemoryPersistence({ appearance: { blur: "mucho" } }),
    );
    expect(store.get().appearance.blur).toBe(1);
  });
});

describe("ModuleManager", () => {
  it("valida el registro", () => {
    const { manager } = setup();
    manager.register(mod("music"));
    expect(() => manager.register(mod("music"))).toThrow(ModuleRegistrationError);
    expect(() => manager.register(mod("core"))).toThrow(/reservado/);
    expect(() => manager.register({ manifest: { id: "BAD" } as never, init: () => {} })).toThrow(
      /Manifiesto inválido/,
    );
  });

  it("inicializa en orden de dependencias y recorre el ciclo de vida", async () => {
    const { manager } = setup();
    const order: string[] = [];
    manager.register(
      mod("academy", { dependsOn: ["music"] }, { init: () => void order.push("academy") }),
    );
    manager.register(
      mod(
        "music",
        {},
        { init: () => void order.push("music"), activate: () => void order.push("music:activate") },
      ),
    );
    await manager.initializeAll();
    expect(order).toEqual(["music", "academy"]);
    await manager.activate("music");
    expect(manager.get("music")?.state).toBe("active");
    await manager.suspend("music");
    expect(manager.get("music")?.state).toBe("suspended");
    await manager.activate("music");
    await manager.disposeAll();
    expect(manager.list().every((m) => m.state === "disposed")).toBe(true);
  });

  it("un módulo que falla no afecta a los demás, pero sí a sus dependientes", async () => {
    const { manager } = setup();
    manager.register(
      mod(
        "music",
        {},
        {
          init: () => {
            throw new Error("sin biblioteca");
          },
        },
      ),
    );
    manager.register(mod("academy", { dependsOn: ["music"] }));
    manager.register(mod("arcade"));
    await manager.initializeAll();
    expect(manager.get("music")?.state).toBe("failed");
    expect(manager.get("music")?.reason).toBe("sin biblioteca");
    expect(manager.get("academy")?.state).toBe("unavailable");
    expect(manager.get("arcade")?.state).toBe("ready");
  });

  it("marca como no disponible por capacidades, plataforma, contratos y dependencias", async () => {
    const { manager } = setup("android");
    manager.register(mod("scanner", { requiredCapabilities: ["filesystem.full"] }));
    manager.register(mod("desktoponly", { platforms: ["windows"] }));
    manager.register(mod("future", { contractsVersion: "0.9.0" }));
    manager.register(mod("orphan", { dependsOn: ["missing"] }));
    await manager.initializeAll();
    expect(manager.get("scanner")?.reason).toMatch(/filesystem.full/);
    expect(manager.get("desktoponly")?.state).toBe("unavailable");
    expect(manager.get("future")?.reason).toMatch(/incompatibles/);
    expect(manager.get("orphan")?.reason).toMatch(/missing/);
  });

  it("detecta dependencias circulares", async () => {
    const { manager } = setup();
    manager.register(mod("aa", { dependsOn: ["bb"] }));
    manager.register(mod("bb", { dependsOn: ["aa"] }));
    await manager.initializeAll();
    expect(manager.get("aa")?.state).toBe("unavailable");
    expect(manager.get("bb")?.reason).toMatch(/circular/);
  });

  it("no entrega almacenamiento sin el permiso storage.own", async () => {
    const { manager, storage } = setup();
    let ctxStorage: NexusModuleStorage | undefined;
    manager.register(
      mod("music", { permissions: [] }, { init: (c) => void (ctxStorage = c.storage) }),
    );
    await manager.initializeAll();
    expect(storage.forModule).not.toHaveBeenCalled();
    expect(() => ctxStorage?.kv.get("x")).toThrow(PermissionDeniedError);
  });

  it("publica cambios de estado en el bus", async () => {
    const { manager, events } = setup();
    const states: string[] = [];
    events.subscribe<{ state: string }>("core.module.state-changed", (e) =>
      states.push(e.payload.state),
    );
    manager.register(mod("music"));
    await manager.initializeAll();
    expect(states).toEqual(["initializing", "ready"]);
  });
});
