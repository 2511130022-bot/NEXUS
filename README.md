# NEXUS

Aplicación modular, local-first y multiplataforma (Windows primero, Android después, iOS a futuro).
Stack: Tauri 2 · React · TypeScript estricto · Rust · SQLite · PNPM Workspaces · Zod · Vitest.

## Requisitos

- Node.js >= 22.12 y PNPM 12 (`npm i -g pnpm`)
- Rust estable + dependencias de Tauri 2 para Windows ([guía oficial](https://tauri.app/start/prerequisites/)) — solo para ejecutar la ventana nativa

## Comandos

| Comando          | Qué hace                                                         |
| ---------------- | ---------------------------------------------------------------- |
| `pnpm install`   | Instala dependencias                                             |
| `pnpm verify`    | Typecheck + ESLint + pruebas + Prettier (debe pasar antes de PR) |
| `pnpm test`      | Pruebas (Vitest)                                                 |
| `pnpm dev`       | Frontend en el navegador (http://localhost:1420)                 |
| `pnpm tauri dev` | App nativa (requiere Rust e iconos, ver docs/status.md)          |
| `pnpm build`     | Compila el frontend                                              |

## Estructura

```
apps/nexus/            único proyecto Tauri (frontend React + src-tauri)
core/                  @nexus/core: ModuleManager, EventBus, permisos, config, logger, capacidades
packages/contracts/    @nexus/contracts: contratos compartidos (Zod + interfaces)
packages/database/     @nexus/database: migraciones, namespaces, almacenamiento
packages/theme-engine/ @nexus/theme-engine: temas -> variables CSS --nx-*
packages/ui/           @nexus/ui: estilos y componentes base
tests/                 pruebas de integración entre paquetes
modules/               un paquete por módulo (los crean sus responsables)
docs/                  arquitectura, contratos, colaboración, ADRs
```

Las carpetas `services/`, `database/`, `themes/`, `scripts/` y `modules/*` no existen aún: se crean cuando tengan contenido real.

Más información: [docs/architecture.md](docs/architecture.md), [docs/contracts.md](docs/contracts.md), [docs/collaboration.md](docs/collaboration.md), [docs/status.md](docs/status.md).
