import { z } from "zod";

/** Permisos que un módulo puede solicitar en su manifiesto. El Core decide cuáles concede. */
export const NEXUS_PERMISSIONS = [
  "storage.own",
  "events.publish",
  "events.subscribe",
  "filesystem.pick",
  "filesystem.read",
  "filesystem.write",
  "audio.playback",
  "notifications",
  "network",
  "ai.local",
  "ai.online",
] as const;

export const nexusPermissionSchema = z.enum(NEXUS_PERMISSIONS);
export type NexusPermission = z.infer<typeof nexusPermissionSchema>;

/** Permisos que NO se conceden por defecto: salen de la máquina o exponen archivos del usuario. */
export const RESTRICTED_PERMISSIONS: readonly NexusPermission[] = [
  "network",
  "ai.online",
  "filesystem.read",
  "filesystem.write",
];

export interface NexusPermissions {
  has(permission: NexusPermission): boolean;
  /** Lanza PermissionDeniedError si el permiso no fue concedido. */
  require(permission: NexusPermission): void;
  list(): readonly NexusPermission[];
}

export class PermissionDeniedError extends Error {
  constructor(
    public readonly moduleId: string,
    public readonly permission: NexusPermission,
  ) {
    super(`El módulo "${moduleId}" no tiene el permiso "${permission}"`);
    this.name = "PermissionDeniedError";
  }
}
