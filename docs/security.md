# Seguridad: modelo de amenazas, aislamiento de datos y CSP

## Qué se protege y de quién

- **Datos de cada módulo frente a los otros módulos**: por errores (un `SELECT` mal escrito, un prefijo equivocado) y por accesos indebidos.
- **Integridad de la base de datos y del Core** frente a SQL de módulos.
- **La interfaz frente a contenido inyectado** (CSP).

**Fuera de alcance, y aquí se dice con claridad**: todos los módulos se ejecutan en el mismo contexto JavaScript del WebView. Un módulo malicioso que pueda leer las variables internas de otro (o inspeccionar la memoria del WebView) podría obtener su token. Los módulos de NEXUS se tratan como código propio revisado en PR, no como código de terceros no confiable. Si algún día se admiten módulos de terceros, el aislamiento debe pasar a procesos o iframes sandbox (ADR 0004).

## Sesiones y tokens (Rust)

1. En cada carga de página el **host Rust** invalida todas las sesiones (`on_page_load`); ningún comando del frontend puede hacerlo.
2. El Core reclama la **sesión privilegiada una sola vez** (`db_claim_core_session`), al arrancar y antes de que exista ningún módulo. Una segunda llamada devuelve `UNAUTHORIZED`.
3. Solo el Core registra módulos (`db_register_module`): ejecuta sus migraciones y recibe un **token opaco de 256 bits** por módulo. Cada id se registra una sola vez por sesión.
4. Ningún comando acepta un id de módulo para acceder a datos: la identidad la fija el token. Tokens y sesión viven en cierres de TypeScript; el módulo solo recibe su objeto `NexusModuleStorage`.
5. Solo hay 10 comandos expuestos, cada uno con un permiso explícito (`allow-db-*`) en `capabilities/default.json`. No existe ningún comando de SQL genérico para el Core.

## Aislamiento de datos (autorizador de SQLite)

No se analiza texto SQL: se instala un **autorizador de SQLite** que el propio motor consulta al preparar cada sentencia, con las tablas, índices y funciones reales que va a tocar.

| Modo                        | Qué permite                                                                                                                                                                                                                                                                            |
| --------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Migración de módulo         | DDL y DML **solo** sobre objetos con su prefijo `m_<id>__` (los índices automáticos de esas tablas incluidos). Tablas virtuales solo `fts5`.                                                                                                                                           |
| Consulta en ejecución       | Solo `SELECT`/`INSERT`/`UPDATE`/`DELETE` sobre su prefijo, CTE (también `count(*)` sobre un CTE), `json_each`/`json_tree`                                                                                                                                                              |
| Siempre prohibido a módulos | `PRAGMA` (salvo `data_version`), `ATTACH`/`DETACH`, `BEGIN`/`COMMIT`/`SAVEPOINT`, `ANALYZE`, `VACUUM`, objetos `TEMP`, `load_extension`, `sqlite_master`, `sqlite_sequence` (por eso **no se admite `AUTOINCREMENT`**), `nexus_*`, tablas de otros módulos, DDL en tiempo de ejecución |

Defensas adicionales:

- Tras cada migración se **audita** `sqlite_master`: solo pueden haberse creado o borrado objetos propios (detecta `ALTER … RENAME` hacia el espacio de otro módulo) y las **claves foráneas** no pueden apuntar fuera del espacio del módulo.
- Las lecturas ambiguas de `count(*)` (¿CTE o tabla ajena?) se resuelven al terminar de preparar la sentencia y **antes de ejecutarla**.
- Un trigger o vista de un módulo que lea datos ajenos falla al ejecutarse (el autorizador se aplica a su cuerpo).
- Modo defensivo de SQLite (sin `writable_schema` ni escritura de tablas sombra), `foreign_keys=ON`, WAL.
- Límites: 1 MiB de SQL, 100 000 filas por consulta, 1 MiB por valor KV, claves de hasta 256 bytes, 10 s por sentencia (se interrumpe con `LIMIT_EXCEEDED`), 120 s por migración.
- Migraciones: versionadas 1..N sin huecos, con checksum (se detecta si se edita una ya aplicada), atómicas (se revierten por completo si fallan) y con detección de bases de datos más nuevas que el código.

Cada una de estas reglas tiene una prueba en `crates/nexus-db/tests/`.

## CSP

Producción (`app.security.csp`):

```
default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:;
font-src 'self' data:; connect-src 'self' ipc: http://ipc.localhost;
object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'
```

| Directiva                                                                              | Motivo                                                                                                                                                                                                                           |
| -------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `default-src 'self'`                                                                   | Todo lo no listado solo puede venir de la propia app                                                                                                                                                                             |
| `script-src 'self'`                                                                    | Sin scripts en línea ni `eval`. El build de Vite emite un único `<script type="module" src>`; Tauri añade nonces/hashes a sus propios scripts                                                                                    |
| `style-src 'self'`                                                                     | Sin estilos en línea. El CSS va en archivos; los colores del tema se aplican con `style.setProperty` (CSSOM), que la CSP no bloquea. **Regla para módulos: no usar el atributo `style="…"` ni `<style>`**                        |
| `img-src 'self' data: blob:`                                                           | Imágenes empaquetadas, `data:` y `blob:` (p. ej. carátulas generadas)                                                                                                                                                            |
| `font-src 'self' data:`                                                                | Sin fuentes remotas; la pila tipográfica usa fuentes del sistema                                                                                                                                                                 |
| `connect-src 'self' ipc: http://ipc.localhost`                                         | Solo el puente IPC de Tauri (`ipc:` en macOS/Linux/Android; `http://ipc.localhost` en Windows). **Sin red externa**: cuando un módulo necesite red debe pasar por un comando de Rust o ampliarse aquí con una revisión explícita |
| `object-src 'none'`, `base-uri 'none'`, `form-action 'none'`, `frame-ancestors 'none'` | Cierran vectores clásicos (plugins, `<base>`, formularios, incrustación)                                                                                                                                                         |

Desarrollo (`devCsp`, solo en `tauri dev`): añade `'unsafe-inline'` a scripts y estilos y `ws://localhost:1420` a `connect-src`, porque Vite inyecta un script de refresco de React y estilos, y usa WebSocket para HMR. **La CSP de desarrollo es más laxa a propósito; lo que cuenta es la de producción.**

Verificación: ver `docs/status.md` (el build real, servido con esta cabecera en WebKitGTK, funciona y bloquea scripts/estilos inyectados). Pendiente: comprobarlo en WebView2 con `pnpm tauri build`. Si aparece un aviso `Refused to …` en la consola de DevTools de la app instalada, pásalo tal cual.
