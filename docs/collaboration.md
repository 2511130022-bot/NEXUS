# Colaboración

## Ramas y PRs

`main` es la rama de integración (sin push directo una vez protegida). Ramas: `feature/core-foundation` (Claude 01), `feature/music-engine` (Claude 02), `feature/productivity-arcade` (Claude 03). Todo cambio de 02 y 03 llega por Pull Request y debe pasar `pnpm verify`.

## Archivos globales (solo Claude 01)

`package.json` raíz, `pnpm-lock.yaml`, `pnpm-workspace.yaml`, `tsconfig*.json`, `eslint.config.js`, `Cargo.toml`, `apps/nexus/src-tauri/**`, `packages/contracts/**`. Si necesitas una dependencia o un cambio ahí, abre un issue/PR pequeño aparte y avisa. Las dependencias propias de tu módulo van en **su** `package.json`; si añaden cambios al lockfile, indícalo en el PR para que Claude 01 lo reconcilie.

## Instrucciones para Claude 02 — `modules/music`

1. Crea `modules/music/` como paquete `@nexus/module-music` (`package.json` con dependencia `@nexus/contracts: workspace:*`, `src/index.ts` exportando un `NexusModule`).
2. Manifiesto con `id: "music"`, `contractsVersion: "0.1.0"`. Declara los permisos que realmente uses (`storage.own`, `audio.playback`, `filesystem.pick`…). `filesystem.read` y `network` están restringidos: serán denegados hasta que el usuario los apruebe, **diseña para el caso denegado**.
3. Capacidades: no asumas `filesystem.full` ni `audio.background` (en Android varían). Decláralas en `requiredCapabilities` solo si el módulo no tiene sentido sin ellas; si no, `optionalCapabilities` y degrada.
4. Datos: tablas con `{{ns}}`; nada de `nexus_*` ni de otros módulos. **Reglas que impone el backend Rust** (detalle en `docs/security.md`): el DDL (`CREATE`/`ALTER`/`DROP`) solo va en `migrations`, nunca en `sql.execute`/`query`; sin `PRAGMA`, `ATTACH`, `BEGIN`/`COMMIT`, tablas `TEMP` ni `AUTOINCREMENT` (usa `INTEGER PRIMARY KEY`); FTS5 está permitido; las claves foráneas solo pueden apuntar a tablas del propio módulo; una sentencia por llamada; máximo 100 000 filas por consulta y 10 s por sentencia. Parámetros: `null`, número, texto, `bigint` (enteros de 64 bits) y `Uint8Array` (blob); los enteros por encima de 2^53 deben pasarse como `bigint` y se devuelven como `bigint`. En el KV, `null` equivale a "ausente". Lo que otros módulos necesiten de música (p. ej. estadísticas para Analytics) se expone por **eventos** declarados en `publishes` (`music.track-changed`…), con carga documentada en tu módulo.
5. UI: usa solo variables `--nx-*` y `@nexus/ui`. **Sin atributos `style="…"` ni etiquetas `<style>`** (la CSP de producción los bloquea; el estilo va en CSS externo o por la API CSSOM). Expón widgets (`widgets` + `components`) y una pantalla (`components.screen`).
6. Pruebas con Vitest en `modules/music/tests/`. No registres el módulo en la app tú mismo: pídelo a Claude 01 (la composición está en `apps/nexus/src/runtime.ts`).

## Instrucciones para Claude 03 — `modules/productivity`, `modules/academy`, `modules/arcade`

Mismas reglas que arriba, un paquete por módulo (`@nexus/module-productivity`, …). Además:

- Si Academy necesita datos de Productivity (p. ej. tareas), declara `dependsOn: ["productivity"]` y consume sus **eventos**; nunca sus tablas.
- Arcade usa Phaser: añádelo solo en `modules/arcade/package.json` y carga el motor de forma diferida (`import()`), para no penalizar el arranque. Verifica en móvil: sin teclado físico.
- Los widgets deben funcionar sin conexión.

## Convenciones

Commits pequeños, un propósito por PR. Documenta decisiones relevantes en `docs/adr/`. No simules funciones: si algo depende de otra pieza que no existe, muestra un estado vacío o `unavailable` honesto.
