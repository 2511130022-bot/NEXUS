/** Versión de los contratos. Cambios incompatibles => major (o minor mientras sea 0.x). */
export const NEXUS_CONTRACTS_VERSION = "0.1.0";

export interface Semver {
  major: number;
  minor: number;
  patch: number;
}

export function parseSemver(value: string): Semver | null {
  const m = /^(\d+)\.(\d+)\.(\d+)$/.exec(value);
  if (!m) return null;
  return { major: Number(m[1]), minor: Number(m[2]), patch: Number(m[3]) };
}

/**
 * Un módulo declara la versión de contratos contra la que fue escrito.
 * Compatible si: mismo major y, mientras major sea 0, mismo minor; en otro caso minor <= el del Core.
 */
export function isContractsVersionCompatible(
  moduleVersion: string,
  coreVersion: string = NEXUS_CONTRACTS_VERSION,
): boolean {
  const mod = parseSemver(moduleVersion);
  const core = parseSemver(coreVersion);
  if (!mod || !core) return false;
  if (mod.major !== core.major) return false;
  if (core.major === 0) return mod.minor === core.minor;
  return mod.minor <= core.minor;
}
