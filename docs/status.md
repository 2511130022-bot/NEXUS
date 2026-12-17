# Estado del proyecto (2026-12-16)

La verificación se divide en cuatro niveles. Cada afirmación indica quién la comprobó y dónde.

## 1. Verificado por el usuario en Windows

- La **versión anterior** (fundación + iconos provisionales) se ejecutó correctamente en una ventana nativa de Tauri 2 en Windows, tras instalar Rust y las herramientas de compilación de C++.

> La versión actual (SQLite, navegación, dashboard) **todavía no se ha ejecutado en Windows**. Es lo primero que hay que comprobar (ver "Lista de comprobación en Windows").

## 2. Verificado en el entorno de desarrollo (Linux, sin Windows ni WebView2)

| Qué                                | Cómo                                                                                                            | Resultado                                                                                        |
| ---------------------------------- | --------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| Tipado estricto, ESLint, Prettier  | `pnpm verify`                                                                                                   | sin errores                                                                                      |
| Pruebas TypeScript                 | `pnpm test` (Vitest)                                                                                            | 87 pruebas (contratos, Core, dashboard, navegación, base de datos, cliente Tauri, tema, teclado) |
| Pruebas Rust de `nexus-db`         | `pnpm test:rust`                                                                                                | 44 pruebas: aislamiento (17), migraciones (11), sesiones (9), valores (5), IPC (2)               |
| Contrato TypeScript ↔ Rust         | pruebas que hablan con el binario Rust real (`nexus-db-harness`)                                                | 6 pruebas; se omiten solo si no hay `cargo`                                                      |
| Consistencia de comandos           | prueba de los 5 sitios donde se declaran los comandos `db_*`                                                    | OK                                                                                               |
| El crate de Tauri compila          | `pnpm check:tauri` (Rust 1.97, Tauri 2.13.1)                                                                    | OK; incluye validación de `tauri.conf.json` y de los permisos de `capabilities/`                 |
| Permisos de comandos son validados | se introdujo un permiso inexistente a propósito                                                                 | el build falló, como debe                                                                        |
| Interfaz renderiza y es responsive | build real servido y manejado en WebKitGTK (motor de WebView de Tauri en Linux) con capturas a 1200 px y 390 px | OK tras corregir 2 defectos de CSS                                                               |
| CSP de producción                  | build real servido con esa cabecera en WebKitGTK                                                                | la app funciona y se bloquean scripts/estilos en línea inyectados                                |

## 3. NO verificado

- **Compilación y ejecución en Windows** de la versión actual: `rusqlite` con `bundled` compila SQLite en C con MSVC; debería funcionar pero no se ha probado.
- `pnpm tauri dev` y `pnpm tauri build` (instalador) en Windows; render en **WebView2** (las capturas son de WebKitGTK).
- Que el gancho `on_page_load` invalide las sesiones también en WebView2 y con la recarga en caliente de Vite (ver comprobación 4).
- La ubicación real del archivo de base de datos en Windows y su comportamiento con antivirus/OneDrive.
- `devCsp` con la recarga en caliente de Vite dentro de Tauri.
- `clippy` y `rustfmt` (no instalados en el entorno de desarrollo).
- Android e iOS: la arquitectura los contempla, no se ha intentado ninguna compilación.
- Rendimiento con bases de datos grandes y accesibilidad con lector de pantalla real (solo se han probado a nivel de lógica el teclado y `aria-current`).
- La interfaz del dashboard no tiene pruebas automáticas de DOM (la lógica sí); la comprobación visual fue manual.

## Lista de comprobación en Windows (en este orden)

1. `pnpm install` y `pnpm verify:all` (si falla algo aquí, es un problema de entorno o de compilación).
2. `pnpm tauri dev`: debe abrir la ventana. En **Ajustes** debe poner "se guardan en una base de datos SQLite local". Si pone "no se guardan", abre DevTools (clic derecho → Inspeccionar) y pásame el error de la consola.
3. Cambia el tema, mueve el control de desenfoque, cierra la app y vuelve a abrirla: las preferencias deben conservarse. En **Inicio → Personalizar**, mueve u oculta un widget, reinicia: debe conservarse.
4. Con la app abierta, recarga la página (Ctrl+R): debe seguir funcionando y no mostrar errores `UNAUTHORIZED` en consola.
5. `pnpm tauri build` y ejecuta el instalador generado; repite el punto 3. Revisa la consola por avisos de CSP.
6. El archivo de datos está en `%APPDATA%\app.nexus.desktop\nexus.sqlite`.

## Pendiente de decisión o trabajo

- Sustituir el icono provisional por el definitivo (`pnpm tauri icon ruta\logo.png`, PNG cuadrado de 1024×1024).
- Persistir en Rust el tamaño/posición de la ventana, y logs a archivo (hoy solo consola y memoria).
- Una API de transacciones multi-sentencia para módulos requeriría ampliar `NexusModuleSql` en los contratos (cambio de versión de contratos): se pospone hasta que Música lo necesite.
- Campo de icono en el manifiesto para la barra de navegación (hoy todos los módulos usan el icono genérico).
- Arrastrar y soltar en el dashboard (hoy mover con botones, accesible por teclado).
- Registro de módulos reales en `apps/nexus/src/runtime.ts`: lo hace Claude 01 cuando Claude 02 y 03 entreguen sus paquetes. **No hay ningún módulo registrado ni ficticio.**
