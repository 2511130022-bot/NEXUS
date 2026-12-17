# ADR 0003 — SQLite en el host Rust con `rusqlite`

**Estado**: aceptada e implementada (2026-12-16). Sustituye a la propuesta anterior.

**Decisión**: comandos Tauri propios sobre un crate Rust independiente, `crates/nexus-db`, con `rusqlite` 0.44 (SQLite empaquetada con `bundled`) en lugar de `tauri-plugin-sql`.

**Motivos**

- Rust puede imponer el aislamiento por módulo con el **autorizador de SQLite** (decide sobre las acciones reales) en vez de con expresiones regulares sobre texto, que es lo único posible desde TypeScript.
- Una sola conexión con WAL, transacciones y límites de tiempo/filas controlados.
- El crate no depende de Tauri: se prueba con `cargo test` sin ventana ni librerías gráficas.
- Mismo código en Windows y Android.

**Consecuencias**

- Dos implementaciones de migraciones: la de Rust (producción) y `runMigrations` de `@nexus/database` (TypeScript, para pruebas y navegador). Se mantienen alineadas con las mismas pruebas de comportamiento y con pruebas de contrato que hablan con el binario Rust real.
- `scopeSql` (TypeScript) queda como barrera de contrato para el driver de pruebas; **ya no es la defensa en producción**.
- El proyecto Tauri depende del crate por ruta (`../../../crates/nexus-db`).
