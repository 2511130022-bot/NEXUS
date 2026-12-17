# Arquitectura

## Principio de dependencias

```
modules/*  ──▶  @nexus/contracts  ◀──  @nexus/core  ◀──  apps/nexus
                                        ▲
                    @nexus/database ────┘ (implementa ModuleStorageProvider)
```

- Un módulo **solo** importa `@nexus/contracts` (y `@nexus/ui` / CSS `--nx-*` para su interfaz). Nunca importa `@nexus/core`, `@nexus/database` ni otro módulo.
- El Core solo conoce contratos; el almacenamiento se inyecta (`ModuleStorageProvider`). Así el mismo Core funciona con SQLite del host Rust o con el driver de pruebas.
- `apps/nexus` es el único sitio donde se componen Core + base de datos + módulos (`src/runtime.ts`).
  En producción el almacenamiento lo implementa el backend Rust (`crates/nexus-db`, ver `docs/security.md`); en el navegador (`pnpm dev`) no hay SQLite y la app lo indica: usa memoria.

## Ciclo de vida de un módulo

`registered → initializing → ready → active ⇄ suspended → disposed`; además `unavailable` (capacidades, plataforma, contratos o dependencias no satisfechas) y `failed` (excepción). Un módulo caído no detiene a los demás; sus dependientes pasan a `unavailable`. Cada cambio se publica en `core.module.state-changed`.

## Qué impone el Core

- **Manifiesto validado** con Zod; ids reservados (`core`, `nexus`).
- **Permisos**: declarados en el manifiesto; el Core concede según política. Restringidos por defecto: `network`, `ai.online`, `filesystem.read/write`.
- **Eventos**: un módulo solo publica los eventos declarados en `publishes` (prefijo `<id>.`) y necesita `events.publish` / `events.subscribe`. `core.*` es exclusivo del Core. Los fallos de un manejador se aíslan.
- **Capacidades por plataforma**: Android/iOS no asumen acceso total a archivos ni atajos globales.
- **Datos**: cada módulo solo ve su espacio (ver abajo).

## Datos

En producción los datos viven en SQLite dentro del backend Rust (`crates/nexus-db`), que impone todo lo que sigue con el autorizador de SQLite. `@nexus/database` conserva una implementación en TypeScript (sobre `SqlDriver`) para pruebas y como contrato de referencia. Detalles y reglas exactas: `docs/security.md`.

- Tabla `nexus_migrations` registra versión y checksum por ámbito (`core` o id de módulo); se detectan huecos, migraciones editadas y bases más nuevas que el código.
- Tablas de módulo: prefijo `m_<id>__` (`{{ns}}` en el SQL). `scopeSql` rechaza `nexus_*`, prefijos ajenos, `ATTACH`, `PRAGMA`, `sqlite_master`…
- KV por ámbito en `nexus_kv`.
- **Limitación conocida**: `scopeSql` es una barrera de contrato, no un sandbox frente a código hostil. El aislamiento fuerte debe aplicarlo el host Rust (ADR 0003, pendiente de aprobación).

## Sistema visual

`ThemeDefinition` (Zod) → `themeToCssVariables(theme, preferencias)` → variables `--nx-*`. Los módulos consumen variables y componentes de `@nexus/ui`, no colores literales. Se incluyen 3 temas; todos cumplen contraste WCAG AA para texto, texto atenuado y acento (verificado por pruebas). Añadir un tema = registrar un objeto válido, sin tocar módulos.

## Navegación y dashboard

- `NavigationController` (Core) decide los destinos (Inicio, módulos utilizables, Ajustes), activa/suspende módulos al navegar y publica `core.navigation.changed`.
- `DashboardStore` (Core) concilia la disposición guardada con los widgets disponibles (módulos utilizables con capacidades satisfechas + widgets del Core), la persiste y admite mover, redimensionar y ocultar.
- `FloatingNav` (`@nexus/ui`): barra de vidrio flotante, abajo en pantallas estrechas y arriba desde 720 px; flechas/Inicio/Fin mueven el foco, `aria-current` marca el destino; con muchos destinos se desplaza horizontalmente.
- Rejilla del dashboard: 4 columnas → 2 (≤900 px) → 1 (≤560 px).
