import type { NavItem } from "@nexus/ui";
import { FloatingNav } from "@nexus/ui";
import { useMemo, useState, type ReactNode } from "react";
import { useNavigation } from "./hooks";
import type { Runtime } from "./runtime";
import { Dashboard } from "./views/Dashboard";
import { ModuleHost } from "./views/ModuleHost";
import { Settings } from "./views/Settings";

export function App({ runtime }: { runtime: Runtime }): ReactNode {
  const { current, destinations } = useNavigation(runtime);
  const [notice, setNotice] = useState<string | null>(null);

  const items = useMemo<NavItem[]>(
    () =>
      destinations.map((d) => ({
        id: d.id,
        label: d.label,
        icon: d.kind === "home" ? "home" : d.kind === "settings" ? "settings" : "apps",
      })),
    [destinations],
  );

  const select = (id: string) => {
    setNotice(null);
    runtime.navigation
      .navigate(id)
      .then((r) => {
        if (!r.ok) setNotice(r.error);
      })
      .catch((e: unknown) => setNotice(e instanceof Error ? e.message : String(e)));
  };

  const moduleId = current.startsWith("module:") ? current.slice("module:".length) : null;

  return (
    <>
      <FloatingNav
        items={items}
        activeId={current}
        onSelect={select}
        ariaLabel="Navegación principal"
      />
      <main className="app-main" id="main">
        {notice && (
          <p role="alert" className="notice">
            {notice}{" "}
            <button type="button" className="link-button" onClick={() => setNotice(null)}>
              Cerrar
            </button>
          </p>
        )}
        {current === "home" && <Dashboard runtime={runtime} />}
        {current === "settings" && <Settings runtime={runtime} />}
        {moduleId && <ModuleHost runtime={runtime} moduleId={moduleId} />}
      </main>
    </>
  );
}
