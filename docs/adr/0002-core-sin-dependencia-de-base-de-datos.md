# ADR 0002 — El Core no depende de la base de datos

**Decisión**: el Core define `ModuleStorageProvider`; `@nexus/database` lo implementa; la app los conecta. `SqlDriver` abstrae SQLite.
**Motivo**: probar el Core sin SQLite nativa, y permitir cambiar el driver (host Rust) sin tocar el Core ni los módulos.
