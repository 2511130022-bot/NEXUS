import { applyCssVariables, themeToCssVariables } from "@nexus/theme-engine";
import { Button, GlassPanel } from "@nexus/ui";
import { useEffect, useState, useSyncExternalStore } from "react";
import type { Runtime } from "./runtime";

function useConfig(runtime: Runtime) {
  return useSyncExternalStore(
    (cb) => runtime.config.subscribe(cb),
    () => runtime.config.get(),
  );
}

/**
 * Pantalla de fundación: solo muestra el estado real del Core y permite probar el sistema de
 * temas. El dashboard y la navegación flotante llegan en la siguiente etapa.
 */
export function App({ runtime }: { runtime: Runtime }) {
  const config = useConfig(runtime);
  const { appearance } = config;
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const theme = runtime.themes.resolve(appearance.themeId);
    applyCssVariables(document.documentElement, themeToCssVariables(theme, appearance), theme.id);
  }, [runtime, appearance]);

  const update = (patch: Partial<typeof appearance>) => {
    setError(null);
    runtime.config.set("appearance", patch).catch((e: unknown) => setError(String(e)));
  };

  const modules = runtime.modules.list();

  return (
    <main
      style={{
        maxWidth: 880,
        margin: "0 auto",
        padding: "calc(var(--nx-space-unit) * 4)",
        display: "grid",
        gap: 16,
      }}
    >
      <header>
        <h1 style={{ margin: 0 }}>NEXUS</h1>
        <p className="nx-muted" style={{ margin: 0 }}>
          Fundación del Core · plataforma: {runtime.capabilities.platform}
        </p>
      </header>

      <GlassPanel aria-labelledby="theme-title">
        <h2 id="theme-title" style={{ marginTop: 0 }}>
          Apariencia
        </h2>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 12 }}>
          {runtime.themes.list().map((t) => (
            <Button
              key={t.id}
              variant={t.id === appearance.themeId ? "primary" : "default"}
              aria-pressed={t.id === appearance.themeId}
              onClick={() => update({ themeId: t.id })}
            >
              {t.name}
            </Button>
          ))}
        </div>
        <label style={{ display: "block", marginBottom: 8 }}>
          Desenfoque ({Math.round(appearance.blur * 100)}%){" "}
          <input
            className="nx-field"
            type="range"
            min={0}
            max={1}
            step={0.05}
            value={appearance.blur}
            onChange={(e) => update({ blur: Number(e.target.value) })}
          />
        </label>
        <label style={{ display: "block", marginBottom: 8 }}>
          Opacidad del vidrio ({Math.round(appearance.surfaceOpacity * 100)}%){" "}
          <input
            className="nx-field"
            type="range"
            min={0.3}
            max={1}
            step={0.05}
            value={appearance.surfaceOpacity}
            onChange={(e) => update({ surfaceOpacity: Number(e.target.value) })}
          />
        </label>
        <label style={{ display: "block", marginBottom: 8 }}>
          Acento{" "}
          <input
            className="nx-field"
            type="color"
            value={appearance.accent ?? runtime.themes.resolve(appearance.themeId).colors.accent}
            onChange={(e) => update({ accent: e.target.value })}
          />{" "}
          <Button onClick={() => update({ accent: null })} disabled={appearance.accent === null}>
            Restablecer
          </Button>
        </label>
        <label>
          <input
            type="checkbox"
            checked={appearance.reduceMotion}
            onChange={(e) => update({ reduceMotion: e.target.checked })}
          />{" "}
          Reducir movimiento
        </label>
        <p className="nx-muted" style={{ marginBottom: 0 }}>
          Las preferencias se conservan solo durante esta sesión hasta conectar SQLite.
        </p>
        {error && (
          <p role="alert" style={{ color: "var(--nx-color-danger)" }}>
            {error}
          </p>
        )}
      </GlassPanel>

      <GlassPanel aria-labelledby="mod-title">
        <h2 id="mod-title" style={{ marginTop: 0 }}>
          Módulos
        </h2>
        {modules.length === 0 ? (
          <p className="nx-muted" style={{ margin: 0 }}>
            Ningún módulo registrado todavía.
          </p>
        ) : (
          <ul>
            {modules.map((m) => (
              <li key={m.id}>
                {m.manifest.name}: {m.state}
                {m.reason ? ` (${m.reason})` : ""}
              </li>
            ))}
          </ul>
        )}
      </GlassPanel>
    </main>
  );
}
