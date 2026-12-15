# Estado de la fundación (2026-12-15)

## Verificado (ejecutado)

- `pnpm verify` (typecheck, ESLint, 40 pruebas Vitest, Prettier) pasa.
- `pnpm --filter @nexus/app build` (Vite) compila el frontend.

## NO verificado

- Compilación de Rust/Tauri: el entorno de desarrollo no tiene Rust y no permite instalarlo. `src-tauri` está escrito pero **sin compilar**.
- `Cargo.lock` no existe (se genera en la primera compilación; debe versionarse).
- Iconos: `tauri build/dev` en Windows exige `src-tauri/icons/icon.ico`. Genéralos con `pnpm tauri icon ruta/logo.png` (1024×1024 recomendado).
- Ejecución en Windows/Android reales; la detección de plataforma es provisional (user agent).
- La CSP de `tauri.conf.json` no se ha probado en `tauri dev`.

## Pendiente de aprobación

1. ADR 0003 (SQLite en Rust con `rusqlite`).
2. Zustand y Playwright: **no instalados** (sin uso aún). Se añadirán cuando el estado de UI global y las pruebas E2E los necesiten.
3. Fijar TypeScript 6.0.3 (ADR 0001).

## Siguiente etapa (tras aprobar)

Host Rust + `SqlDriver` real, persistencia de configuración en `nexus_kv`, navegación flotante, dashboard configurable.
