# ADR 0003 — SQLite en el host Rust (PROPUESTA, requiere aprobación)

**Estado**: pendiente. No hay implementación Rust todavía.
**Propuesta**: comandos Tauri propios con `rusqlite` (0.44) en lugar de `tauri-plugin-sql`, de modo que Rust pueda (a) aplicar el prefijo de espacio por módulo con un parser real y no con expresiones regulares, (b) mantener una única conexión con WAL y transacciones, y (c) funcionar igual en Windows y Android. El frontend implementaría `SqlDriver` invocando esos comandos.
**Alternativa**: `tauri-plugin-sql` (menos código propio, pero sin control del aislamiento por módulo).
**Riesgo actual**: mientras tanto, `scopeSql` (TypeScript) es solo una barrera de contrato.
