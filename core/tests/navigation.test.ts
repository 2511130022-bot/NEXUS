import { describe, expect, it, vi } from "vitest";
import { NAVIGATION_EVENT, NavigationController } from "../src";
import { makeManager, stubModule } from "./helpers";

async function setup(hooks: Record<string, Parameters<typeof stubModule>[1]> = {}) {
  const ctx = makeManager();
  for (const id of ["music", "academy"]) ctx.manager.register(stubModule(id, hooks[id] ?? {}));
  await ctx.manager.initializeAll();
  const nav = new NavigationController({
    manager: ctx.manager,
    events: ctx.events,
    logger: ctx.logger,
  });
  return { ...ctx, nav };
}

describe("NavigationController", () => {
  it("lista inicio, módulos utilizables y ajustes", async () => {
    const { nav, manager } = await setup();
    expect(nav.destinations().map((d) => d.id)).toEqual([
      "home",
      "module:music",
      "module:academy",
      "settings",
    ]);
    expect(nav.destinations()[1]).toMatchObject({
      kind: "module",
      label: "MUSIC",
      moduleId: "music",
    });
    expect(nav.current()).toBe("home");
    manager.register(stubModule("late"));
    // los módulos registrados pero no inicializados no aparecen
    expect(nav.destinations().map((d) => d.id)).not.toContain("module:late");
  });

  it("activa el módulo de destino y suspende el anterior", async () => {
    const calls: string[] = [];
    const { nav, manager } = await setup({
      music: {
        activate: () => void calls.push("music+"),
        suspend: () => void calls.push("music-"),
      },
      academy: {
        activate: () => void calls.push("academy+"),
        suspend: () => void calls.push("academy-"),
      },
    });
    expect(await nav.navigate("module:music")).toEqual({ ok: true });
    expect(manager.get("music")?.state).toBe("active");
    await nav.navigate("module:academy");
    expect(manager.get("music")?.state).toBe("suspended");
    expect(manager.get("academy")?.state).toBe("active");
    await nav.navigate("settings");
    expect(manager.get("academy")?.state).toBe("suspended");
    await nav.navigate("module:music"); // reanuda desde suspended
    expect(calls).toEqual(["music+", "music-", "academy+", "academy-", "music+"]);
  });

  it("publica el evento y avisa a los observadores", async () => {
    const { nav, events } = await setup();
    const seen: unknown[] = [];
    events.subscribe(NAVIGATION_EVENT, (e) => seen.push(e.payload));
    const listener = vi.fn();
    nav.subscribe(listener);
    await nav.navigate("module:music");
    await nav.navigate("music"); // destino inexistente: sin cambios
    expect(seen).toEqual([{ from: "home", to: "module:music" }]);
    expect(listener).toHaveBeenCalledOnce();
  });

  it("rechaza destinos desconocidos y no cambia nada al repetir el actual", async () => {
    const { nav } = await setup();
    expect(await nav.navigate("module:nope")).toMatchObject({ ok: false });
    expect(await nav.navigate("home")).toEqual({ ok: true });
    expect(nav.current()).toBe("home");
  });

  it("si el módulo falla al activarse, vuelve al inicio con el motivo", async () => {
    const { nav, manager } = await setup({
      music: {
        activate: () => {
          throw new Error("sin audio");
        },
      },
    });
    const r = await nav.navigate("module:music");
    expect(r).toMatchObject({ ok: false });
    expect(r.ok === false && r.error).toMatch(/sin audio/);
    expect(nav.current()).toBe("home");
    expect(manager.get("music")?.state).toBe("failed");
    expect(nav.destinations().map((d) => d.id)).not.toContain("module:music");
  });

  it("serializa navegaciones concurrentes", async () => {
    const order: string[] = [];
    const slow = (name: string) => async () => {
      await new Promise((r) => setTimeout(r, 5));
      order.push(name);
    };
    const { nav } = await setup({
      music: { activate: slow("music+") },
      academy: { activate: slow("academy+") },
    });
    const [a, b] = await Promise.all([
      nav.navigate("module:music"),
      nav.navigate("module:academy"),
    ]);
    expect(a.ok && b.ok).toBe(true);
    expect(order).toEqual(["music+", "academy+"]);
    expect(nav.current()).toBe("module:academy");
  });

  it("vuelve al inicio si el módulo actual deja de estar disponible", async () => {
    const { nav, manager } = await setup();
    await nav.navigate("module:music");
    await manager.disposeAll();
    await vi.waitFor(() => expect(nav.current()).toBe("home"));
  });
});

describe("ModuleManager.subscribe", () => {
  it("avisa de cada cambio y el contador crece", async () => {
    const { manager } = makeManager();
    const l = vi.fn();
    manager.subscribe(l);
    const before = manager.snapshot();
    manager.register(stubModule("music"));
    await manager.initializeAll();
    expect(l).toHaveBeenCalled();
    expect(manager.snapshot()).toBeGreaterThan(before);
  });
});
