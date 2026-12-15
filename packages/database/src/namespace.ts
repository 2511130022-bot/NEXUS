export class NamespaceViolationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "NamespaceViolationError";
  }
}

/** `music` -> `m_music__`; `my-module` -> `m_my_module__`. */
export function namespacePrefix(moduleId: string): string {
  return `m_${moduleId.replace(/-/g, "_")}__`;
}

const FORBIDDEN = [
  /\bATTACH\b/i,
  /\bDETACH\b/i,
  /\bPRAGMA\b/i,
  /\bVACUUM\b/i,
  /\bload_extension\b/i,
  /\bsqlite_(master|schema|temp_master)\b/i,
];

/**
 * Resuelve `{{ns}}` y rechaza SQL que apunte fuera del espacio del módulo.
 * AVISO: es una barrera de contrato para evitar errores y accesos accidentales, no un sandbox
 * contra código malicioso. El aislamiento fuerte pertenece al host Rust (ver docs/adr/0003).
 */
export function scopeSql(moduleId: string, sql: string): string {
  const prefix = namespacePrefix(moduleId);
  for (const rule of FORBIDDEN) {
    if (rule.test(sql))
      throw new NamespaceViolationError(`SQL no permitido para módulos: ${rule.source}`);
  }
  if (/\bnexus_[a-z_]+/i.test(sql)) {
    throw new NamespaceViolationError("Los módulos no pueden acceder a tablas del Core (nexus_*)");
  }
  const resolved = sql.replaceAll("{{ns}}", prefix);
  for (const match of resolved.matchAll(/\bm_[a-z0-9_]*?__/gi)) {
    if (match[0].toLowerCase() !== prefix) {
      throw new NamespaceViolationError(`Acceso a un espacio ajeno: "${match[0]}"`);
    }
  }
  if (resolved.includes("{{")) throw new NamespaceViolationError("Marcador desconocido en el SQL");
  return resolved;
}
