# Contratos (`@nexus/contracts` v0.1.0)

Fuente oficial. No se modifican unilateralmente: cualquier cambio va por PR revisado por Claude 01.
Versionado: `NEXUS_CONTRACTS_VERSION`. Mientras sea 0.x, un módulo solo es compatible con el **mismo minor**; desde 1.x, con el mismo major y minor menor o igual.

| Contrato                       | Archivo           | Resumen                                                                            |
| ------------------------------ | ----------------- | ---------------------------------------------------------------------------------- |
| `NexusModuleManifest`          | `manifest.ts`     | id, versión, permisos, capacidades, dependencias, eventos publicados               |
| `NexusModule`                  | `context.ts`      | `manifest`, `migrations`, `widgets`, `components`, `init/activate/suspend/dispose` |
| `NexusModuleContext`           | `context.ts`      | lo único que recibe un módulo                                                      |
| `NexusEvent` / `NexusEventBus` | `events.ts`       | `publish`, `subscribe` (patrón exacto o `prefijo.*`)                               |
| `NexusLogger`                  | `logger.ts`       | `debug/info/warn/error/child`                                                      |
| `NexusModuleStorage`           | `storage.ts`      | `kv` y `sql` (espacio privado)                                                     |
| `NexusPermissions`             | `permissions.ts`  | `has`, `require`, `list`                                                           |
| `WidgetDefinition`             | `widget.ts`       | tamaños en rejilla 1..4, capacidades requeridas                                    |
| `NexusCapabilities`            | `capabilities.ts` | `has(capability)`, `platform`                                                      |
| Configuración                  | `config.ts`       | `nexusConfigSchema`, `NexusModuleSettings`                                         |
| Temas                          | `theme.ts`        | `themeDefinitionSchema`                                                            |

## Ejemplo mínimo de módulo

```ts
import type { NexusModule } from "@nexus/contracts";

export const notes: NexusModule = {
  manifest: {
    id: "notes",
    name: "Notas",
    version: "1.0.0",
    contractsVersion: "0.1.0",
    permissions: ["storage.own", "events.publish"],
    publishes: ["notes.created"],
  },
  migrations: [
    {
      version: 1,
      name: "init",
      sql: "CREATE TABLE {{ns}}notes (id INTEGER PRIMARY KEY, body TEXT NOT NULL)",
    },
  ],
  async init(ctx) {
    await ctx.storage.sql.execute("INSERT INTO {{ns}}notes (body) VALUES (?)", ["hola"]);
    ctx.events.publish("notes.created", { body: "hola" });
  },
};
```

Una prueba equivalente con SQLite real está en `tests/integration.test.ts`.

## Reglas de migraciones

Numeradas 1..N sin huecos. **Nunca edites una migración ya publicada**: añade una nueva (el checksum lo detecta). Todas las tablas e índices llevan `{{ns}}`.
