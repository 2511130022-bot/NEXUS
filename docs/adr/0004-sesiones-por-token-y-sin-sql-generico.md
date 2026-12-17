# ADR 0004 — Sesiones por token y sin SQL genérico expuesto

**Estado**: aceptada e implementada (2026-12-16).

**Contexto**: se pidió "implementar el `SqlDriver` real y conectarlo al Core". `SqlDriver` (exec/run/all/transaction) es una interfaz de SQL genérico. Exponerla al WebView por IPC permitiría a cualquier código JavaScript ejecutar SQL sobre toda la base de datos, justo lo que se quiere impedir.

**Decisión**

- El Core conecta con Rust mediante **adaptadores estrechos** que implementan las interfaces que ya existían: `ModuleStorageProvider` (almacenamiento de módulos), `ConfigPersistence` y `LayoutPersistence` (preferencias y dashboard) y `NexusModuleSettings`. Ninguno ofrece SQL arbitrario al Core.
- `SqlDriver` se mantiene (sobre `node:sqlite`) para pruebas y como contrato de referencia.
- Identidad por **token** emitido por Rust, no por un id de módulo enviado por el llamante. La sesión del Core se reclama una vez por carga de página y el host la reinicia en cada carga.

**Límite reconocido**: todos los módulos comparten el contexto JavaScript. Esto protege frente a errores y accesos indebidos, no frente a un módulo hostil capaz de inspeccionar la memoria de otro. Para módulos de terceros habría que aislar en procesos o iframes sandbox.

**Alternativas descartadas**: exponer `SqlDriver` por IPC (rompe el aislamiento); `tauri-plugin-sql` (SQL genérico por diseño).
