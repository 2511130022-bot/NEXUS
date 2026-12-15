# ADR 0001 — Monorepo PNPM, paquetes internos como TypeScript fuente

**Decisión**: PNPM workspaces; los paquetes internos exportan su `src/index.ts` (sin paso de build) y los consume Vite/Vitest directamente. Contratos con Zod (validación en runtime) + interfaces TS para lo que son funciones.
**Motivo**: iteración rápida y un solo grafo de tipos; sin builds intermedios que se desincronicen.
**Coste**: los paquetes no son publicables tal cual; si algún día se publican, habrá que añadir build.
**Versiones** (comprobadas el 2026-12-15): TypeScript fijado a 6.0.3 porque `typescript-eslint` 8.76 declara soporte `<6.1.0` (TS 7 aún no es compatible); ESLint 9 (la 10 es compatible con typescript-eslint, pero `@eslint/js` y plugins se alinean mejor en 9).
