import type { AvailableWidget } from "@nexus/core";
import type { ReactNode } from "react";
import { useModulesVersion } from "./hooks";
import type { Runtime } from "./runtime";

/**
 * Widgets del propio Core: muestran estado real del sistema. No pertenecen a ningún módulo
 * (id de módulo `core`) y no simulan datos de Music, Productivity, Academy ni Arcade.
 */
export const CORE_WIDGETS: AvailableWidget[] = [
  {
    id: "core/modules",
    moduleId: "core",
    definition: {
      id: "modules",
      title: "Módulos",
      description: "Estado de los módulos instalados",
      sizes: [
        { w: 2, h: 1 },
        { w: 2, h: 2 },
        { w: 4, h: 1 },
      ],
      defaultSize: { w: 2, h: 1 },
      requiredCapabilities: [],
    },
  },
  {
    id: "core/system",
    moduleId: "core",
    definition: {
      id: "system",
      title: "Sistema",
      description: "Plataforma, almacenamiento y tema",
      sizes: [
        { w: 2, h: 1 },
        { w: 2, h: 2 },
      ],
      defaultSize: { w: 2, h: 1 },
      requiredCapabilities: [],
    },
  },
];

const STATE_LABEL: Record<string, string> = {
  registered: "registrado",
  initializing: "iniciando",
  ready: "listo",
  active: "activo",
  suspended: "en segundo plano",
  disposed: "cerrado",
  unavailable: "no disponible",
  failed: "con errores",
};

function ModulesWidget({ runtime }: { runtime: Runtime }): ReactNode {
  useModulesVersion(runtime);
  const modules = runtime.modules.list();
  if (modules.length === 0) {
    return (
      <p className="nx-muted">
        Todavía no hay módulos instalados. Cuando se registren aparecerán aquí.
      </p>
    );
  }
  return (
    <ul className="plain-list">
      {modules.map((m) => (
        <li key={m.id}>
          <strong>{m.manifest.name}</strong>{" "}
          <span className="nx-muted">
            {STATE_LABEL[m.state] ?? m.state}
            {m.reason ? ` · ${m.reason}` : ""}
          </span>
        </li>
      ))}
    </ul>
  );
}

function SystemWidget({ runtime }: { runtime: Runtime }): ReactNode {
  const theme = runtime.themes.resolve(runtime.config.get().appearance.themeId);
  const storage =
    runtime.storage.kind === "sqlite"
      ? "SQLite local (persistente)"
      : "Solo memoria (no se guarda)";
  return (
    <dl className="facts">
      <dt>Plataforma</dt>
      <dd>{runtime.capabilities.platform}</dd>
      <dt>Almacenamiento</dt>
      <dd>{storage}</dd>
      <dt>Tema</dt>
      <dd>{theme.name}</dd>
    </dl>
  );
}

export const CORE_WIDGET_COMPONENTS: Record<string, (props: { runtime: Runtime }) => ReactNode> = {
  modules: ModulesWidget,
  system: SystemWidget,
};
