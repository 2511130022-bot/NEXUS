import {
  widgetSizeSchema,
  type NexusCapabilities,
  type NexusLogger,
  type ParsedWidgetDefinition,
  type WidgetSize,
} from "@nexus/contracts";
import { z } from "zod";
import type { ModuleRecord } from "./module-manager";

export const dashboardLayoutSchema = z.object({
  version: z.literal(1),
  items: z.array(
    z.object({
      /** `<moduleId>/<widgetId>`; los widgets del propio Core usan `core/<id>`. */
      widgetId: z.string().min(1),
      size: widgetSizeSchema,
      hidden: z.boolean().default(false),
    }),
  ),
});
export type DashboardLayout = z.output<typeof dashboardLayoutSchema>;
export type DashboardItem = DashboardLayout["items"][number];

export interface AvailableWidget {
  /** Id global `<moduleId>/<id>`. */
  id: string;
  moduleId: string;
  definition: ParsedWidgetDefinition;
}

export const widgetGlobalId = (moduleId: string, widgetId: string): string =>
  `${moduleId}/${widgetId}`;

const USABLE_STATES = new Set(["ready", "active", "suspended"]);

/** Widgets ofrecidos por módulos utilizables cuyas capacidades requeridas existen en la plataforma. */
export function collectAvailableWidgets(
  modules: readonly ModuleRecord[],
  capabilities: NexusCapabilities,
  builtin: readonly AvailableWidget[] = [],
): AvailableWidget[] {
  const out = [...builtin];
  for (const m of modules) {
    if (!USABLE_STATES.has(m.state)) continue;
    for (const w of m.widgets) {
      if (!w.requiredCapabilities.every((c) => capabilities.has(c))) continue;
      out.push({ id: widgetGlobalId(m.id, w.id), moduleId: m.id, definition: w });
    }
  }
  return out;
}

const sameSize = (a: WidgetSize, b: WidgetSize): boolean => a.w === b.w && a.h === b.h;
const allows = (w: AvailableWidget, size: WidgetSize): boolean =>
  w.definition.sizes.some((s) => sameSize(s, size));

/**
 * Concilia la disposición guardada con los widgets disponibles ahora:
 * - conserva orden, tamaño y visibilidad de lo que sigue existiendo (corrige tamaños que ya no son válidos);
 * - añade al final los widgets nuevos con su tamaño por defecto;
 * - CONSERVA las entradas de widgets no disponibles (p. ej. un módulo que falló un arranque) para no
 *   perder la configuración del usuario; simplemente no se muestran.
 * Una disposición corrupta se descarta por completo.
 */
export function reconcileLayout(
  stored: unknown,
  available: readonly AvailableWidget[],
): DashboardLayout {
  const parsed = dashboardLayoutSchema.safeParse(stored);
  const byId = new Map(available.map((w) => [w.id, w]));
  const seen = new Set<string>();
  const items: DashboardItem[] = [];
  for (const item of parsed.success ? parsed.data.items : []) {
    if (seen.has(item.widgetId)) continue;
    seen.add(item.widgetId);
    const w = byId.get(item.widgetId);
    items.push(
      w && !allows(w, item.size) ? { ...item, size: { ...w.definition.defaultSize } } : item,
    );
  }
  for (const w of available) {
    if (!seen.has(w.id))
      items.push({ widgetId: w.id, size: { ...w.definition.defaultSize }, hidden: false });
  }
  return { version: 1, items };
}

export interface VisibleWidget {
  item: DashboardItem;
  widget: AvailableWidget;
}

/** Elementos que se pueden pintar: disponibles ahora, en el orden del usuario. */
export function widgetsInLayout(
  layout: DashboardLayout,
  available: readonly AvailableWidget[],
): VisibleWidget[] {
  const byId = new Map(available.map((w) => [w.id, w]));
  const out: VisibleWidget[] = [];
  for (const item of layout.items) {
    const widget = byId.get(item.widgetId);
    if (widget) out.push({ item, widget });
  }
  return out;
}

/** Mueve un widget `offset` posiciones entre los disponibles (negativo = antes). */
export function moveWidget(
  layout: DashboardLayout,
  widgetId: string,
  offset: number,
  available: readonly AvailableWidget[],
): DashboardLayout {
  const ids = new Set(available.map((w) => w.id));
  const visibleIdx = layout.items.flatMap((it, i) => (ids.has(it.widgetId) ? [i] : []));
  const pos = visibleIdx.findIndex((i) => layout.items[i]?.widgetId === widgetId);
  if (pos < 0) throw new RangeError(`Widget no disponible: ${widgetId}`);
  const target = Math.min(Math.max(pos + offset, 0), visibleIdx.length - 1);
  if (target === pos) return layout;
  const from = visibleIdx[pos] as number;
  const to = visibleIdx[target] as number;
  const items = [...layout.items];
  const [moved] = items.splice(from, 1);
  items.splice(to, 0, moved as DashboardItem);
  return { ...layout, items };
}

export function resizeWidget(
  layout: DashboardLayout,
  widgetId: string,
  size: WidgetSize,
  available: readonly AvailableWidget[],
): DashboardLayout {
  const w = available.find((x) => x.id === widgetId);
  if (!w) throw new RangeError(`Widget no disponible: ${widgetId}`);
  if (!allows(w, size))
    throw new RangeError(`El widget ${widgetId} no admite el tamaño ${size.w}x${size.h}`);
  return {
    ...layout,
    items: layout.items.map((it) => (it.widgetId === widgetId ? { ...it, size: { ...size } } : it)),
  };
}

export function setWidgetHidden(
  layout: DashboardLayout,
  widgetId: string,
  hidden: boolean,
): DashboardLayout {
  if (!layout.items.some((it) => it.widgetId === widgetId))
    throw new RangeError(`Widget desconocido: ${widgetId}`);
  return {
    ...layout,
    items: layout.items.map((it) => (it.widgetId === widgetId ? { ...it, hidden } : it)),
  };
}

export interface LayoutPersistence {
  load(): Promise<unknown>;
  save(layout: DashboardLayout): Promise<void>;
}

type Listener = (layout: DashboardLayout) => void;

/** Disposición del dashboard con persistencia; la instantánea es estable hasta que cambia. */
export class DashboardStore {
  private layout: DashboardLayout;
  private readonly listeners = new Set<Listener>();

  private constructor(
    initial: DashboardLayout,
    private readonly persistence: LayoutPersistence,
    private readonly available: () => readonly AvailableWidget[],
  ) {
    this.layout = initial;
  }

  static async create(
    persistence: LayoutPersistence,
    available: () => readonly AvailableWidget[],
    logger?: NexusLogger,
  ): Promise<DashboardStore> {
    let stored: unknown;
    try {
      stored = await persistence.load();
    } catch (err) {
      logger?.error("No se pudo leer la disposición del dashboard; se usa la predeterminada", err);
    }
    if (stored !== undefined && !dashboardLayoutSchema.safeParse(stored).success) {
      logger?.warn("Disposición del dashboard inválida; se usa la predeterminada");
    }
    return new DashboardStore(reconcileLayout(stored, available()), persistence, available);
  }

  get(): DashboardLayout {
    return this.layout;
  }

  visible(): VisibleWidget[] {
    return widgetsInLayout(this.layout, this.available());
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** Recalcula tras cambios en los módulos; solo guarda si algo cambió. */
  async refresh(): Promise<void> {
    const next = reconcileLayout(this.layout, this.available());
    if (JSON.stringify(next) !== JSON.stringify(this.layout)) await this.commit(next);
  }

  move(widgetId: string, offset: number): Promise<void> {
    return this.commit(moveWidget(this.layout, widgetId, offset, this.available()));
  }
  resize(widgetId: string, size: WidgetSize): Promise<void> {
    return this.commit(resizeWidget(this.layout, widgetId, size, this.available()));
  }
  setHidden(widgetId: string, hidden: boolean): Promise<void> {
    return this.commit(setWidgetHidden(this.layout, widgetId, hidden));
  }
  reset(): Promise<void> {
    return this.commit(reconcileLayout(undefined, this.available()));
  }

  private async commit(next: DashboardLayout): Promise<void> {
    if (next === this.layout) return;
    await this.persistence.save(next);
    this.layout = next;
    for (const l of [...this.listeners]) l(next);
  }
}
