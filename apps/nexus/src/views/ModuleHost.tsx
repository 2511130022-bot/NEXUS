import { GlassPanel } from "@nexus/ui";
import type { ComponentType, ReactNode } from "react";
import { ErrorBoundary } from "../ErrorBoundary";
import type { Runtime } from "../runtime";

/** Pantalla principal de un módulo (`components.screen`), aislada con un límite de errores. */
export function ModuleHost({
  runtime,
  moduleId,
}: {
  runtime: Runtime;
  moduleId: string;
}): ReactNode {
  const name = runtime.modules.get(moduleId)?.manifest.name ?? moduleId;
  const screen = runtime.modules.getComponents(moduleId)["screen"];
  if (typeof screen !== "function") {
    return (
      <GlassPanel>
        <p className="nx-muted">El módulo «{name}» no ofrece una pantalla.</p>
      </GlassPanel>
    );
  }
  const Screen = screen as ComponentType;
  return (
    <ErrorBoundary
      key={moduleId}
      onError={(err) => runtime.logger.error(`La pantalla del módulo "${moduleId}" falló`, err)}
      fallback={(err) => (
        <GlassPanel role="alert">
          <h2>El módulo «{name}» ha fallado</h2>
          <p className="nx-muted">{err.message}</p>
        </GlassPanel>
      )}
    >
      <Screen />
    </ErrorBoundary>
  );
}
