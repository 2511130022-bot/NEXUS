import { Button, GlassPanel } from "@nexus/ui";
import { useState, type ReactNode } from "react";
import { useConfig } from "../hooks";
import type { Runtime } from "../runtime";

export function Settings({ runtime }: { runtime: Runtime }): ReactNode {
  const { appearance } = useConfig(runtime);
  const [error, setError] = useState<string | null>(null);
  const theme = runtime.themes.resolve(appearance.themeId);

  const update = (patch: Partial<typeof appearance>) => {
    setError(null);
    runtime.config
      .set("appearance", patch)
      .catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)));
  };

  return (
    <section aria-labelledby="settings-title" className="stack">
      <div className="view-header">
        <h1 id="settings-title">Ajustes</h1>
      </div>

      <GlassPanel aria-labelledby="appearance-title">
        <h2 id="appearance-title">Apariencia</h2>
        <div className="chip-row" role="group" aria-label="Tema">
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
        <label className="field-row">
          <span>Desenfoque ({Math.round(appearance.blur * 100)}%)</span>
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
        <label className="field-row">
          <span>Opacidad del vidrio ({Math.round(appearance.surfaceOpacity * 100)}%)</span>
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
        <label className="field-row">
          <span>Acento</span>
          <span>
            <input
              className="nx-field"
              type="color"
              value={appearance.accent ?? theme.colors.accent}
              onChange={(e) => update({ accent: e.target.value })}
            />{" "}
            <Button onClick={() => update({ accent: null })} disabled={appearance.accent === null}>
              Restablecer
            </Button>
          </span>
        </label>
        <label className="field-row">
          <span>Densidad</span>
          <select
            className="nx-field"
            value={appearance.density}
            onChange={(e) => update({ density: e.target.value as typeof appearance.density })}
          >
            <option value="comfortable">Cómoda</option>
            <option value="compact">Compacta</option>
          </select>
        </label>
        <label className="field-row">
          <span>Reducir movimiento</span>
          <input
            type="checkbox"
            checked={appearance.reduceMotion}
            onChange={(e) => update({ reduceMotion: e.target.checked })}
          />
        </label>
        {error && (
          <p role="alert" className="error-text">
            {error}
          </p>
        )}
      </GlassPanel>

      <GlassPanel aria-labelledby="storage-title">
        <h2 id="storage-title">Almacenamiento</h2>
        {runtime.storage.kind === "sqlite" ? (
          <p className="nx-muted">
            Tus preferencias y la disposición del inicio se guardan en una base de datos SQLite
            local, en este dispositivo.
          </p>
        ) : (
          <p role="status" className="warn-text">
            Las preferencias no se guardan: {runtime.storage.reason}.
          </p>
        )}
      </GlassPanel>
    </section>
  );
}
