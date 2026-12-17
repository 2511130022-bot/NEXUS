import type { VisibleWidget } from "@nexus/core";
import { Button, GlassPanel } from "@nexus/ui";
import { useState, type ComponentType, type ReactNode } from "react";
import { CORE_WIDGET_COMPONENTS } from "../coreWidgets";
import { ErrorBoundary } from "../ErrorBoundary";
import { useDashboard } from "../hooks";
import type { Runtime } from "../runtime";

function WidgetBody({
  runtime,
  widget,
}: {
  runtime: Runtime;
  widget: VisibleWidget["widget"];
}): ReactNode {
  if (widget.moduleId === "core") {
    const Core = CORE_WIDGET_COMPONENTS[widget.definition.id];
    return Core ? <Core runtime={runtime} /> : <p className="nx-muted">Widget sin componente.</p>;
  }
  const component = runtime.modules.getComponents(widget.moduleId)[widget.definition.id];
  if (typeof component !== "function")
    return <p className="nx-muted">Este widget no ofrece componente.</p>;
  const Widget = component as ComponentType;
  return (
    <ErrorBoundary
      onError={(err) => runtime.logger.error(`El widget "${widget.id}" falló`, err)}
      fallback={(err) => <p role="alert">El widget ha fallado: {err.message}</p>}
    >
      <Widget />
    </ErrorBoundary>
  );
}

/** Dashboard configurable: orden, tamaño y visibilidad se guardan en SQLite. */
export function Dashboard({ runtime }: { runtime: Runtime }): ReactNode {
  const { visible } = useDashboard(runtime);
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const act = (promise: Promise<void>) => {
    setError(null);
    promise.catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)));
  };

  const shown = editing ? visible : visible.filter((v) => !v.item.hidden);

  return (
    <section aria-labelledby="dash-title">
      <div className="view-header">
        <h1 id="dash-title">Inicio</h1>
        <div className="view-actions">
          {editing && (
            <Button onClick={() => act(runtime.dashboard.reset())}>Restablecer disposición</Button>
          )}
          <Button
            variant={editing ? "primary" : "default"}
            aria-pressed={editing}
            onClick={() => setEditing((e) => !e)}
          >
            {editing ? "Terminar" : "Personalizar"}
          </Button>
        </div>
      </div>
      {error && (
        <p role="alert" className="error-text">
          {error}
        </p>
      )}

      {shown.length === 0 ? (
        <GlassPanel>
          <p className="nx-muted">
            {visible.length === 0
              ? "No hay widgets disponibles. Los módulos instalados los añadirán aquí."
              : "Todos los widgets están ocultos. Pulsa «Personalizar» para mostrarlos."}
          </p>
        </GlassPanel>
      ) : (
        <ul className="dash-grid">
          {shown.map(({ item, widget }, index) => (
            <li
              key={widget.id}
              className="dash-item"
              data-w={item.size.w}
              data-h={item.size.h}
              data-hidden={item.hidden || undefined}
            >
              <GlassPanel className="dash-card" aria-label={widget.definition.title}>
                <header className="dash-card__head">
                  <h2>{widget.definition.title}</h2>
                  {editing && (
                    <div className="dash-controls">
                      <Button
                        aria-label={`Mover «${widget.definition.title}» antes`}
                        disabled={index === 0}
                        onClick={() => act(runtime.dashboard.move(widget.id, -1))}
                      >
                        ←
                      </Button>
                      <Button
                        aria-label={`Mover «${widget.definition.title}» después`}
                        disabled={index === shown.length - 1}
                        onClick={() => act(runtime.dashboard.move(widget.id, 1))}
                      >
                        →
                      </Button>
                      <select
                        className="nx-field"
                        aria-label={`Tamaño de «${widget.definition.title}»`}
                        value={`${item.size.w}x${item.size.h}`}
                        onChange={(e) => {
                          const [w, h] = e.target.value.split("x").map(Number) as [number, number];
                          act(runtime.dashboard.resize(widget.id, { w, h }));
                        }}
                      >
                        {widget.definition.sizes.map((s) => (
                          <option key={`${s.w}x${s.h}`} value={`${s.w}x${s.h}`}>
                            {s.w}×{s.h}
                          </option>
                        ))}
                      </select>
                      <Button
                        onClick={() => act(runtime.dashboard.setHidden(widget.id, !item.hidden))}
                      >
                        {item.hidden ? "Mostrar" : "Ocultar"}
                      </Button>
                    </div>
                  )}
                </header>
                {item.hidden ? (
                  <p className="nx-muted">Oculto: no aparece en el inicio.</p>
                ) : (
                  <WidgetBody runtime={runtime} widget={widget} />
                )}
              </GlassPanel>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
