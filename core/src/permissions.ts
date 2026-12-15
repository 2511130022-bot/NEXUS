import {
  PermissionDeniedError,
  RESTRICTED_PERMISSIONS,
  type NexusPermission,
  type NexusPermissions,
} from "@nexus/contracts";

export interface PermissionDecision {
  granted: NexusPermission[];
  denied: NexusPermission[];
}

export interface PermissionPolicy {
  resolve(moduleId: string, requested: readonly NexusPermission[]): PermissionDecision;
}

/**
 * Política por defecto, orientada a privacidad: concede lo solicitado salvo los permisos
 * restringidos (red, IA online, archivos), que requieren aprobación explícita del usuario.
 */
export function createDefaultPolicy(
  approved: Readonly<Record<string, readonly NexusPermission[]>> = {},
): PermissionPolicy {
  return {
    resolve(moduleId, requested) {
      const ok = new Set(approved[moduleId] ?? []);
      const granted: NexusPermission[] = [];
      const denied: NexusPermission[] = [];
      for (const p of new Set(requested)) {
        if (RESTRICTED_PERMISSIONS.includes(p) && !ok.has(p)) denied.push(p);
        else granted.push(p);
      }
      return { granted, denied };
    },
  };
}

export function createPermissions(
  moduleId: string,
  granted: readonly NexusPermission[],
): NexusPermissions {
  const set = new Set(granted);
  return {
    has: (p) => set.has(p),
    require(p) {
      if (!set.has(p)) throw new PermissionDeniedError(moduleId, p);
    },
    list: () => [...set],
  };
}
