import type { WidgetDefinition } from "@nexus/contracts";
import { describe, expect, it, vi } from "vitest";
import {
  DashboardStore,
  collectAvailableWidgets,
  moveWidget,
  reconcileLayout,
  resizeWidget,
  setWidgetHidden,
  widgetsInLayout,
  type AvailableWidget,
  type DashboardLayout,
} from "../src";
import { makeManager, size, stubModule } from "./helpers";

const widget = (id: string, extra: Partial<WidgetDefinition> = {}): WidgetDefinition => ({
  id,
  title: id,
  sizes: [size(1, 1), size(2, 1)],
  defaultSize: size(1, 1),
  ...extra,
});

const avail = (...ids: string[]): AvailableWidget[] =>
  ids.map((id) => ({
    id,
    moduleId: id.split("/")[0] as string,
    definition: {
      id: id.split("/")[1] as string,
      title: id,
      sizes: [size(1, 1), size(2, 1)],
      defaultSize: size(1, 1),
      requiredCapabilities: [],
    },
  }));

describe("collectAvailableWidgets", () => {
  it("solo incluye widgets de módulos utilizables con capacidades satisfechas", async () => {
    const { manager, capabilities } = makeManager("android");
    manager.register(
      stubModule("music", {
        widgets: [widget("recent"), widget("scan", { requiredCapabilities: ["filesystem.full"] })],
      }),
    );
    manager.register(
      stubModule("broken", {
        widgets: [widget("w")],
        init: () => {
          throw new Error("x");
        },
      }),
    );
    await manager.initializeAll();
    const ids = collectAvailableWidgets(manager.list(), capabilities).map((w) => w.id);
    expect(ids).toEqual(["music/recent"]);
  });
  it("antepone los widgets propios del Core", () => {
    const { capabilities } = makeManager();
    expect(
      collectAvailableWidgets([], capabilities, avail("core/system")).map((w) => w.id),
    ).toEqual(["core/system"]);
  });
});

describe("reconcileLayout", () => {
  it("crea la disposición inicial con los tamaños por defecto", () => {
    const l = reconcileLayout(undefined, avail("core/a", "music/b"));
    expect(l.items.map((i) => [i.widgetId, i.size, i.hidden])).toEqual([
      ["core/a", size(1, 1), false],
      ["music/b", size(1, 1), false],
    ]);
  });
  it("conserva orden, tamaño y visibilidad y añade los nuevos al final", () => {
    const stored: DashboardLayout = {
      version: 1,
      items: [
        { widgetId: "music/b", size: size(2, 1), hidden: true },
        { widgetId: "core/a", size: size(1, 1), hidden: false },
      ],
    };
    const l = reconcileLayout(stored, avail("core/a", "music/b", "academy/c"));
    expect(l.items.map((i) => i.widgetId)).toEqual(["music/b", "core/a", "academy/c"]);
    expect(l.items[0]).toMatchObject({ size: size(2, 1), hidden: true });
  });
  it("corrige tamaños que el widget ya no admite", () => {
    const stored = { version: 1, items: [{ widgetId: "core/a", size: size(4, 4), hidden: false }] };
    expect(reconcileLayout(stored, avail("core/a")).items[0]?.size).toEqual(size(1, 1));
  });
  it("conserva las entradas de widgets no disponibles y elimina duplicados", () => {
    const stored = {
      version: 1,
      items: [
        { widgetId: "gone/x", size: size(2, 1), hidden: false },
        { widgetId: "core/a", size: size(1, 1), hidden: false },
        { widgetId: "core/a", size: size(2, 1), hidden: true },
      ],
    };
    const l = reconcileLayout(stored, avail("core/a"));
    expect(l.items.map((i) => i.widgetId)).toEqual(["gone/x", "core/a"]);
    expect(widgetsInLayout(l, avail("core/a")).map((v) => v.widget.id)).toEqual(["core/a"]);
  });
  it("descarta una disposición corrupta", () => {
    expect(reconcileLayout({ version: 9, items: "x" }, avail("core/a")).items).toHaveLength(1);
    expect(reconcileLayout(null, [])).toEqual({ version: 1, items: [] });
  });
});

describe("operaciones", () => {
  const a = avail("core/a", "music/b", "academy/c");
  const base = reconcileLayout(undefined, a);
  it("mueve entre los widgets disponibles, saltando huérfanos, y respeta los extremos", () => {
    const withOrphan: DashboardLayout = {
      version: 1,
      items: [
        base.items[0]!,
        { widgetId: "gone/x", size: size(1, 1), hidden: false },
        base.items[1]!,
        base.items[2]!,
      ],
    };
    const moved = moveWidget(withOrphan, "music/b", -1, a);
    // el orden visible es el pedido y la entrada huérfana (módulo no disponible) no se pierde
    expect(widgetsInLayout(moved, a).map((v) => v.widget.id)).toEqual([
      "music/b",
      "core/a",
      "academy/c",
    ]);
    expect(moved.items.map((i) => i.widgetId)).toContain("gone/x");
    expect(moved.items).toHaveLength(4);
    expect(moveWidget(base, "core/a", -5, a)).toBe(base);
    expect(moveWidget(base, "core/a", 99, a).items.at(-1)?.widgetId).toBe("core/a");
    expect(() => moveWidget(base, "gone/x", 1, a)).toThrow(RangeError);
  });
  it("redimensiona solo a tamaños admitidos", () => {
    expect(resizeWidget(base, "core/a", size(2, 1), a).items[0]?.size).toEqual(size(2, 1));
    expect(() => resizeWidget(base, "core/a", size(3, 3), a)).toThrow(/no admite/);
    expect(() => resizeWidget(base, "gone/x", size(1, 1), a)).toThrow(RangeError);
  });
  it("oculta y muestra", () => {
    const hidden = setWidgetHidden(base, "music/b", true);
    expect(hidden.items[1]?.hidden).toBe(true);
    expect(setWidgetHidden(hidden, "music/b", false).items[1]?.hidden).toBe(false);
    expect(() => setWidgetHidden(base, "nope/x", true)).toThrow(RangeError);
  });
});

describe("DashboardStore", () => {
  const memory = (initial?: unknown) => {
    let value = initial;
    return {
      load: async () => value,
      save: vi.fn(async (l: unknown) => void (value = structuredClone(l))),
      peek: () => value,
    };
  };

  it("persiste cada cambio, notifica y mantiene la instantánea estable", async () => {
    const p = memory();
    const a = avail("core/a", "music/b");
    const store = await DashboardStore.create(p, () => a);
    const first = store.get();
    expect(store.get()).toBe(first);
    const seen = vi.fn();
    store.subscribe(seen);
    await store.move("music/b", -1);
    await store.resize("core/a", size(2, 1));
    await store.setHidden("core/a", true);
    expect(seen).toHaveBeenCalledTimes(3);
    expect(store.get()).not.toBe(first);
    expect((p.peek() as DashboardLayout).items.map((i) => i.widgetId)).toEqual([
      "music/b",
      "core/a",
    ]);
    // un nuevo arranque recupera lo guardado
    const again = await DashboardStore.create(p, () => a);
    expect(again.get().items[1]).toMatchObject({
      widgetId: "core/a",
      size: size(2, 1),
      hidden: true,
    });
    await again.reset();
    expect(again.get().items.map((i) => i.widgetId)).toEqual(["core/a", "music/b"]);
  });

  it("no cambia el estado si falla el guardado", async () => {
    const p = {
      load: async () => undefined,
      save: vi.fn(async () => {
        throw new Error("disco lleno");
      }),
    };
    const store = await DashboardStore.create(p, () => avail("core/a", "music/b"));
    const before = store.get();
    await expect(store.move("music/b", -1)).rejects.toThrow("disco lleno");
    expect(store.get()).toBe(before);
  });

  it("refresh incorpora widgets nuevos y solo guarda si algo cambió", async () => {
    let current = avail("core/a");
    const p = memory();
    const store = await DashboardStore.create(p, () => current);
    await store.refresh();
    expect(p.save).not.toHaveBeenCalled();
    current = avail("core/a", "music/b");
    await store.refresh();
    expect(p.save).toHaveBeenCalledOnce();
    expect(store.visible().map((v) => v.widget.id)).toEqual(["core/a", "music/b"]);
  });

  it("arranca con la predeterminada si la lectura falla o lo guardado es inválido", async () => {
    const failing = {
      load: async () => {
        throw new Error("x");
      },
      save: async () => {},
    };
    expect((await DashboardStore.create(failing, () => avail("core/a"))).get().items).toHaveLength(
      1,
    );
    expect(
      (await DashboardStore.create(memory({ basura: true }), () => avail("core/a"))).get().items,
    ).toHaveLength(1);
  });
});
