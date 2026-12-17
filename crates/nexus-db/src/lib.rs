//! # nexus-db
//!
//! Capa SQLite de NEXUS. Un único `NexusDb` posee la conexión y aplica, en el backend:
//!
//! * **Sesiones**: el Core reclama una sesión privilegiada una sola vez por carga de página;
//!   solo con ella puede registrar módulos. Cada módulo recibe un token opaco que Rust asocia a
//!   su id. Ningún comando acepta un id de módulo para acceder a datos: la identidad la fija el
//!   token, no el llamante.
//! * **Aislamiento**: un autorizador de SQLite (ver `guard`) decide sobre las acciones reales de
//!   cada sentencia. Un módulo solo toca tablas con su prefijo `m_<id>__`; en tiempo de ejecución
//!   no puede hacer DDL; ni `PRAGMA`, ni `ATTACH`, ni transacciones propias.
//! * **Migraciones**: versionadas por ámbito, con checksum, transaccionales y auditadas (tras cada
//!   migración se comprueba que solo se crearon/borraron objetos del propio módulo y que sus
//!   claves foráneas no apuntan fuera de su espacio).
//!
//! Límite conocido: el aislamiento protege frente a errores y accesos indebidos entre módulos,
//! pero todos los módulos comparten el contexto JavaScript del WebView; un módulo hostil capaz
//! de leer los cierres de otro podría obtener su token. Ver docs/security.md.
mod error;
mod guard;
pub mod ipc;
mod values;

pub use error::{DbError, DbResult, ErrorCode};
pub use values::Row;

use fallible_iterator::FallibleIterator;
use guard::{decide, GuardState, Mode};
use rusqlite::config::DbConfig;
use rusqlite::{params_from_iter, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::{BTreeSet, HashMap, HashSet};
use std::path::Path;
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::{Duration, Instant};

#[derive(Debug, Clone, Deserialize)]
pub struct Migration {
    pub version: u32,
    pub name: String,
    pub sql: String,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
pub struct ExecuteResult {
    pub changes: usize,
}

#[derive(Debug, Clone)]
pub struct DbOptions {
    /// Tiempo máximo de una sentencia de módulo (se interrumpe con LIMIT_EXCEEDED).
    pub statement_timeout: Duration,
    /// Tiempo máximo de una migración de módulo completa.
    pub migration_timeout: Duration,
    pub max_sql_len: usize,
    pub max_rows: usize,
    pub max_kv_value_bytes: usize,
}

impl Default for DbOptions {
    fn default() -> Self {
        Self {
            statement_timeout: Duration::from_secs(10),
            migration_timeout: Duration::from_secs(120),
            max_sql_len: 1024 * 1024,
            max_rows: 100_000,
            max_kv_value_bytes: 1024 * 1024,
        }
    }
}

const RESERVED_MODULE_IDS: [&str; 2] = ["core", "nexus"];
const MAX_KEY_LEN: usize = 256;

/// Migraciones del propio Core (ámbito `core`).
const CORE_MIGRATIONS: &[(&str, &str)] = &[(
    "kv",
    "CREATE TABLE nexus_kv (
        scope TEXT NOT NULL,
        key TEXT NOT NULL,
        value TEXT NOT NULL,
        updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
        PRIMARY KEY (scope, key)
    )",
)];

fn lock<T>(m: &Mutex<T>) -> MutexGuard<'_, T> {
    m.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
}

/// `music` -> `m_music__`; `my-module` -> `m_my_module__`.
pub fn namespace_prefix(module_id: &str) -> String {
    format!("m_{}__", module_id.replace('-', "_"))
}

/// Minúsculas, números y guiones simples; 2..=32; empieza por letra; ids reservados excluidos.
pub fn validate_module_id(id: &str) -> DbResult<()> {
    let ok_len = (2..=32).contains(&id.len());
    let mut chars = id.chars();
    let starts = chars.next().is_some_and(|c| c.is_ascii_lowercase());
    let body = id.chars().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-');
    let hyphens = !id.contains("--") && !id.ends_with('-');
    if !(ok_len && starts && body && hyphens) {
        return Err(DbError::invalid(format!("Id de módulo inválido: «{id}»")));
    }
    if RESERVED_MODULE_IDS.contains(&id) {
        return Err(DbError::invalid(format!("El id «{id}» está reservado")));
    }
    Ok(())
}

/// FNV-1a de 64 bits sobre los bytes UTF-8. Detecta ediciones accidentales de migraciones
/// aplicadas; no es una defensa criptográfica.
pub fn checksum(sql: &str) -> String {
    let mut h: u64 = 0xcbf29ce484222325;
    for b in sql.as_bytes() {
        h ^= u64::from(*b);
        h = h.wrapping_mul(0x100000001b3);
    }
    format!("{h:016x}")
}

fn new_token() -> DbResult<String> {
    let mut buf = [0u8; 32];
    getrandom::fill(&mut buf).map_err(|e| DbError::internal(format!("sin entropía del sistema: {e}")))?;
    Ok(buf.iter().map(|b| format!("{b:02x}")).collect())
}

#[derive(Clone)]
struct ModuleSession {
    id: String,
    prefix: String,
}

#[derive(Default)]
struct Sessions {
    core_token: Option<String>,
    modules: HashMap<String, ModuleSession>,
    registered: HashSet<String>,
}

pub struct NexusDb {
    conn: Mutex<Connection>,
    guard: Arc<Mutex<GuardState>>,
    sessions: Mutex<Sessions>,
    options: DbOptions,
}

/// Contexto de ejecución con la conexión bloqueada: permite alternar el modo del guardián.
struct Ctx<'a> {
    conn: &'a Connection,
    guard: &'a Arc<Mutex<GuardState>>,
    options: &'a DbOptions,
}

impl Ctx<'_> {
    fn set(&self, mode: Mode, prefix: &str, timeout: Option<Duration>) {
        let mut g = lock(self.guard);
        g.mode = mode;
        g.prefix = prefix.to_ascii_lowercase();
        g.deadline = timeout.map(|t| Instant::now() + t);
        g.begin_statement();
    }
    fn internal(&self) {
        self.set(Mode::Internal, "", None);
    }
    fn runtime(&self, prefix: &str) {
        self.set(Mode::Runtime, prefix, Some(self.options.statement_timeout));
    }
    fn migration(&self, prefix: &str) {
        self.set(Mode::Migration, prefix, Some(self.options.migration_timeout));
    }
    fn begin_statement(&self) {
        lock(self.guard).begin_statement();
    }
    /// Se invoca tras preparar una sentencia y antes de ejecutarla.
    fn check_prepared(&self) -> DbResult<()> {
        match lock(self.guard).finish_prepare() {
            Some(reason) => Err(DbError::new(ErrorCode::NamespaceViolation, reason)),
            None => Ok(()),
        }
    }
    fn err(&self, e: rusqlite::Error) -> DbError {
        // Si el guardián denegó algo, ese es el motivo real (SQLite usa códigos distintos según
        // la acción: SQLITE_AUTH para tablas, SQLITE_ERROR para funciones).
        if let Some(reason) = lock(self.guard).take_denial() {
            return DbError::new(ErrorCode::NamespaceViolation, reason);
        }
        if let rusqlite::Error::SqliteFailure(f, msg) = &e {
            match f.code {
                rusqlite::ErrorCode::AuthorizationForStatementDenied => {
                    return DbError::new(ErrorCode::NamespaceViolation, "operación no permitida");
                }
                rusqlite::ErrorCode::OperationInterrupted => {
                    return DbError::new(ErrorCode::LimitExceeded, "La sentencia superó el tiempo máximo permitido");
                }
                _ => {
                    return DbError::new(ErrorCode::Sql, msg.clone().unwrap_or_else(|| e.to_string()));
                }
            }
        }
        DbError::new(ErrorCode::Sql, e.to_string())
    }
}

impl NexusDb {
    pub fn open(path: &Path) -> DbResult<Self> {
        Self::open_with(path, DbOptions::default())
    }

    pub fn open_with(path: &Path, options: DbOptions) -> DbResult<Self> {
        let conn = Connection::open(path).map_err(|e| DbError::internal(format!("no se pudo abrir la base de datos: {e}")))?;
        Self::init(conn, options, true)
    }

    pub fn open_in_memory() -> DbResult<Self> {
        Self::init(
            Connection::open_in_memory().map_err(|e| DbError::internal(e.to_string()))?,
            DbOptions::default(),
            false,
        )
    }

    pub fn open_in_memory_with(options: DbOptions) -> DbResult<Self> {
        Self::init(
            Connection::open_in_memory().map_err(|e| DbError::internal(e.to_string()))?,
            options,
            false,
        )
    }

    fn init(mut conn: Connection, options: DbOptions, wal: bool) -> DbResult<Self> {
        let internal = |e: rusqlite::Error| DbError::internal(format!("configuración de SQLite: {e}"));
        conn.busy_timeout(Duration::from_secs(5)).map_err(internal)?;
        if wal {
            conn.pragma_update(None, "journal_mode", "WAL").map_err(internal)?;
            conn.pragma_update(None, "synchronous", "NORMAL").map_err(internal)?;
        }
        conn.pragma_update(None, "foreign_keys", "ON").map_err(internal)?;
        // Modo defensivo: impide escribir tablas de sistema/sombra y `writable_schema`.
        conn.set_db_config(DbConfig::SQLITE_DBCONFIG_DEFENSIVE, true).map_err(internal)?;

        let guard = Arc::new(Mutex::new(GuardState::new()));
        let g = Arc::clone(&guard);
        conn.authorizer(Some(move |ctx: rusqlite::hooks::AuthContext<'_>| decide(&mut lock(&g), &ctx)))
            .map_err(internal)?;
        let g = Arc::clone(&guard);
        conn.progress_handler(
            1000,
            Some(move || lock(&g).deadline.is_some_and(|d| Instant::now() > d)),
        )
        .map_err(internal)?;

        let db = Self { conn: Mutex::new(conn), guard, sessions: Mutex::new(Sessions::default()), options };
        let core: Vec<Migration> = CORE_MIGRATIONS
            .iter()
            .enumerate()
            .map(|(i, (name, sql))| Migration { version: (i + 1) as u32, name: (*name).into(), sql: (*sql).into() })
            .collect();
        db.with_ctx(|ctx| apply_migrations(ctx, "core", None, &core).map(|_| ()))?;
        Ok(db)
    }

    fn with_ctx<R>(&self, f: impl FnOnce(&Ctx<'_>) -> DbResult<R>) -> DbResult<R> {
        let conn = lock(&self.conn);
        let ctx = Ctx { conn: &conn, guard: &self.guard, options: &self.options };
        let result = f(&ctx);
        {
            let mut g = lock(&self.guard);
            g.mode = Mode::Locked;
            g.deadline = None;
        }
        result
    }

    // ---------------------------------------------------------------- sesiones

    /// Invalida todos los tokens. Lo invoca el host en cada carga de página (nunca el frontend).
    pub fn reset_sessions(&self) {
        *lock(&self.sessions) = Sessions::default();
    }

    /// Una sola vez por carga de página: el Core la reclama al arrancar, antes que cualquier módulo.
    pub fn claim_core_session(&self) -> DbResult<String> {
        let mut s = lock(&self.sessions);
        if s.core_token.is_some() {
            return Err(DbError::unauthorized("La sesión del Core ya fue reclamada en esta carga de página"));
        }
        let token = new_token()?;
        s.core_token = Some(token.clone());
        Ok(token)
    }

    fn require_core(&self, token: &str) -> DbResult<()> {
        match &lock(&self.sessions).core_token {
            Some(t) if t == token => Ok(()),
            _ => Err(DbError::unauthorized("Token del Core inválido")),
        }
    }

    fn module_session(&self, token: &str) -> DbResult<ModuleSession> {
        lock(&self.sessions)
            .modules
            .get(token)
            .cloned()
            .ok_or_else(|| DbError::unauthorized("Token de módulo inválido o caducado"))
    }

    /// Aplica las migraciones del módulo y devuelve su token de acceso.
    pub fn register_module(&self, core_token: &str, module_id: &str, migrations: &[Migration]) -> DbResult<String> {
        self.require_core(core_token)?;
        validate_module_id(module_id)?;
        let prefix = namespace_prefix(module_id);
        {
            let s = lock(&self.sessions);
            if s.registered.contains(module_id) {
                return Err(DbError::unauthorized(format!("El módulo «{module_id}» ya está registrado en esta sesión")));
            }
        }
        self.with_ctx(|ctx| apply_migrations(ctx, module_id, Some(&prefix), migrations).map(|_| ()))?;
        let token = new_token()?;
        let mut s = lock(&self.sessions);
        s.registered.insert(module_id.to_string());
        s.modules.insert(token.clone(), ModuleSession { id: module_id.to_string(), prefix });
        Ok(token)
    }

    // ---------------------------------------------------------------- SQL de módulo

    fn check_sql(&self, sql: &str) -> DbResult<()> {
        if sql.trim().is_empty() {
            return Err(DbError::invalid("SQL vacío"));
        }
        if sql.len() > self.options.max_sql_len {
            return Err(DbError::new(ErrorCode::LimitExceeded, "SQL demasiado largo"));
        }
        Ok(())
    }

    pub fn module_execute(&self, token: &str, sql: &str, params: &[Value]) -> DbResult<ExecuteResult> {
        let session = self.module_session(token)?;
        self.check_sql(sql)?;
        let params = values::params_from_json(params)?;
        let sql = sql.replace("{{ns}}", &session.prefix);
        self.with_ctx(|ctx| {
            ctx.runtime(&session.prefix);
            let mut stmt = ctx.conn.prepare(&sql).map_err(|e| ctx.err(e))?;
            ctx.check_prepared()?;
            if stmt.column_count() > 0 {
                return Err(DbError::invalid("La sentencia devuelve filas: usa query()"));
            }
            let changes = stmt.execute(params_from_iter(params.iter())).map_err(|e| ctx.err(e))?;
            Ok(ExecuteResult { changes })
        })
    }

    pub fn module_query(&self, token: &str, sql: &str, params: &[Value]) -> DbResult<Vec<Row>> {
        let session = self.module_session(token)?;
        self.check_sql(sql)?;
        let params = values::params_from_json(params)?;
        let sql = sql.replace("{{ns}}", &session.prefix);
        let max_rows = self.options.max_rows;
        self.with_ctx(|ctx| {
            ctx.runtime(&session.prefix);
            let mut stmt = ctx.conn.prepare(&sql).map_err(|e| ctx.err(e))?;
            ctx.check_prepared()?;
            let columns: Vec<String> = stmt.column_names().map(|c| c.to_string()).collect();
            let mut rows = stmt.query(params_from_iter(params.iter())).map_err(|e| ctx.err(e))?;
            let mut out = Vec::new();
            while let Some(row) = rows.next().map_err(|e| ctx.err(e))? {
                if out.len() >= max_rows {
                    return Err(DbError::new(ErrorCode::LimitExceeded, format!("Más de {max_rows} filas: pagina la consulta")));
                }
                let mut map = Row::new();
                for (i, name) in columns.iter().enumerate() {
                    let v = row.get_ref(i).map_err(|e| ctx.err(e))?;
                    map.insert(name.clone(), values::value_to_json(v));
                }
                out.push(map);
            }
            Ok(out)
        })
    }

    // ---------------------------------------------------------------- KV

    fn check_key(key: &str) -> DbResult<()> {
        if key.is_empty() || key.len() > MAX_KEY_LEN {
            return Err(DbError::invalid(format!("La clave debe tener entre 1 y {MAX_KEY_LEN} bytes")));
        }
        Ok(())
    }

    fn kv_get(&self, scope: &str, key: &str) -> DbResult<Option<Value>> {
        Self::check_key(key)?;
        self.with_ctx(|ctx| {
            ctx.internal();
            let raw: Option<String> = ctx
                .conn
                .query_row("SELECT value FROM nexus_kv WHERE scope = ?1 AND key = ?2", [scope, key], |r| r.get(0))
                .optional()
                .map_err(|e| ctx.err(e))?;
            raw.map(|s| serde_json::from_str(&s).map_err(|e| DbError::internal(format!("valor KV corrupto: {e}"))))
                .transpose()
        })
    }

    fn kv_set(&self, scope: &str, key: &str, value: &Value) -> DbResult<()> {
        Self::check_key(key)?;
        let json = value.to_string();
        if json.len() > self.options.max_kv_value_bytes {
            return Err(DbError::new(ErrorCode::LimitExceeded, "Valor KV demasiado grande"));
        }
        self.with_ctx(|ctx| {
            ctx.internal();
            ctx.conn
                .execute(
                    "INSERT INTO nexus_kv (scope, key, value) VALUES (?1, ?2, ?3)
                     ON CONFLICT(scope, key) DO UPDATE SET value = excluded.value,
                     updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')",
                    [scope, key, json.as_str()],
                )
                .map_err(|e| ctx.err(e))?;
            Ok(())
        })
    }

    fn kv_delete(&self, scope: &str, key: &str) -> DbResult<()> {
        Self::check_key(key)?;
        self.with_ctx(|ctx| {
            ctx.internal();
            ctx.conn
                .execute("DELETE FROM nexus_kv WHERE scope = ?1 AND key = ?2", [scope, key])
                .map_err(|e| ctx.err(e))?;
            Ok(())
        })
    }

    fn kv_keys(&self, scope: &str) -> DbResult<Vec<String>> {
        self.with_ctx(|ctx| {
            ctx.internal();
            let mut stmt = ctx.conn.prepare("SELECT key FROM nexus_kv WHERE scope = ?1 ORDER BY key").map_err(|e| ctx.err(e))?;
            let keys = stmt
                .query_map([scope], |r| r.get::<_, String>(0))
                .map_err(|e| ctx.err(e))?
                .collect::<Result<Vec<_>, _>>()
                .map_err(|e| ctx.err(e))?;
            Ok(keys)
        })
    }

    pub fn module_kv_get(&self, token: &str, key: &str) -> DbResult<Option<Value>> {
        let s = self.module_session(token)?;
        self.kv_get(&format!("module:{}", s.id), key)
    }
    pub fn module_kv_set(&self, token: &str, key: &str, value: &Value) -> DbResult<()> {
        let s = self.module_session(token)?;
        self.kv_set(&format!("module:{}", s.id), key, value)
    }
    pub fn module_kv_delete(&self, token: &str, key: &str) -> DbResult<()> {
        let s = self.module_session(token)?;
        self.kv_delete(&format!("module:{}", s.id), key)
    }
    pub fn module_kv_keys(&self, token: &str) -> DbResult<Vec<String>> {
        let s = self.module_session(token)?;
        self.kv_keys(&format!("module:{}", s.id))
    }

    /// Ámbitos permitidos al Core: `core` y `settings:<idDeMódulo>`. Nunca `module:*`.
    fn core_scope(scope: &str) -> DbResult<()> {
        if scope == "core" {
            return Ok(());
        }
        match scope.strip_prefix("settings:") {
            Some(id) if validate_module_id(id).is_ok() => Ok(()),
            _ => Err(DbError::invalid(format!("Ámbito KV no permitido para el Core: «{scope}»"))),
        }
    }

    pub fn core_kv_get(&self, core_token: &str, scope: &str, key: &str) -> DbResult<Option<Value>> {
        self.require_core(core_token)?;
        Self::core_scope(scope)?;
        self.kv_get(scope, key)
    }
    pub fn core_kv_set(&self, core_token: &str, scope: &str, key: &str, value: &Value) -> DbResult<()> {
        self.require_core(core_token)?;
        Self::core_scope(scope)?;
        self.kv_set(scope, key, value)
    }
    pub fn core_kv_delete(&self, core_token: &str, scope: &str, key: &str) -> DbResult<()> {
        self.require_core(core_token)?;
        Self::core_scope(scope)?;
        self.kv_delete(scope, key)
    }
    pub fn core_kv_keys(&self, core_token: &str, scope: &str) -> DbResult<Vec<String>> {
        self.require_core(core_token)?;
        Self::core_scope(scope)?;
        self.kv_keys(scope)
    }
}

// -------------------------------------------------------------------- migraciones

fn validate_migrations(ctx: &Ctx<'_>, scope: &str, migrations: &[Migration]) -> DbResult<()> {
    for (i, m) in migrations.iter().enumerate() {
        if m.version as usize != i + 1 {
            return Err(DbError::new(
                ErrorCode::Migration,
                format!("Las migraciones de «{scope}» deben ser 1..N sin huecos ni repeticiones (versión {} en la posición {})", m.version, i + 1),
            ));
        }
        if m.name.trim().is_empty() || m.sql.trim().is_empty() {
            return Err(DbError::new(ErrorCode::Migration, format!("Migración {} de «{scope}» sin nombre o sin SQL", m.version)));
        }
        if m.sql.len() > ctx.options.max_sql_len {
            return Err(DbError::new(ErrorCode::LimitExceeded, format!("Migración {} de «{scope}» demasiado larga", m.version)));
        }
    }
    Ok(())
}

fn object_names(ctx: &Ctx<'_>) -> DbResult<BTreeSet<String>> {
    ctx.internal();
    let mut stmt = ctx.conn.prepare("SELECT name FROM sqlite_master").map_err(|e| ctx.err(e))?;
    let names = stmt
        .query_map([], |r| r.get::<_, String>(0))
        .map_err(|e| ctx.err(e))?
        .collect::<Result<BTreeSet<_>, _>>()
        .map_err(|e| ctx.err(e))?;
    Ok(names)
}

/// Tras una migración de módulo: solo pueden haberse creado/borrado objetos propios y las claves
/// foráneas no pueden apuntar a tablas ajenas.
fn audit_module_migration(ctx: &Ctx<'_>, scope: &str, prefix: &str, before: &BTreeSet<String>) -> DbResult<()> {
    let after = object_names(ctx)?;
    let autoindex = format!("sqlite_autoindex_{prefix}");
    let owned = |n: &str| {
        let l = n.to_ascii_lowercase();
        l.starts_with(prefix) || l.starts_with(&autoindex)
    };
    for name in after.symmetric_difference(before) {
        if !owned(name) {
            return Err(DbError::new(
                ErrorCode::NamespaceViolation,
                format!("La migración de «{scope}» alteró «{name}», que no pertenece a su espacio ({prefix})"),
            ));
        }
    }
    ctx.internal();
    let mut stmt = ctx
        .conn
        .prepare(
            "SELECT m.name, f.\"table\" FROM sqlite_master m, pragma_foreign_key_list(m.name) f
             WHERE m.type = 'table' AND substr(lower(m.name), 1, length(?1)) = ?1",
        )
        .map_err(|e| ctx.err(e))?;
    let fks = stmt
        .query_map([prefix], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))
        .map_err(|e| ctx.err(e))?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| ctx.err(e))?;
    for (table, parent) in fks {
        if !parent.to_ascii_lowercase().starts_with(prefix) {
            return Err(DbError::new(
                ErrorCode::NamespaceViolation,
                format!("«{table}» tiene una clave foránea hacia «{parent}», fuera del espacio del módulo"),
            ));
        }
    }
    Ok(())
}

/// Ejecuta el SQL sentencia a sentencia reiniciando el estado del guardián entre ellas.
fn run_batch(ctx: &Ctx<'_>, sql: &str) -> DbResult<()> {
    let mut batch = rusqlite::Batch::new(ctx.conn, sql);
    loop {
        ctx.begin_statement();
        let Some(mut stmt) = batch.next().map_err(|e| ctx.err(e))? else {
            return Ok(());
        };
        ctx.check_prepared()?;
        if stmt.column_count() > 0 {
            let mut rows = stmt.query([]).map_err(|e| ctx.err(e))?;
            while rows.next().map_err(|e| ctx.err(e))?.is_some() {}
        } else {
            stmt.execute([]).map_err(|e| ctx.err(e))?;
        }
    }
}

fn apply_migrations(ctx: &Ctx<'_>, scope: &str, prefix: Option<&str>, migrations: &[Migration]) -> DbResult<Vec<u32>> {
    validate_migrations(ctx, scope, migrations)?;
    ctx.internal();
    ctx.conn
        .execute_batch(
            "CREATE TABLE IF NOT EXISTS nexus_migrations (
               scope TEXT NOT NULL, version INTEGER NOT NULL, name TEXT NOT NULL,
               checksum TEXT NOT NULL, applied_at TEXT NOT NULL,
               PRIMARY KEY (scope, version))",
        )
        .map_err(|e| ctx.err(e))?;

    let applied: Vec<(u32, String)> = {
        let mut stmt = ctx
            .conn
            .prepare("SELECT version, checksum FROM nexus_migrations WHERE scope = ?1 ORDER BY version")
            .map_err(|e| ctx.err(e))?;
        let rows = stmt
            .query_map([scope], |r| Ok((r.get::<_, u32>(0)?, r.get::<_, String>(1)?)))
            .map_err(|e| ctx.err(e))?
            .collect::<Result<Vec<_>, _>>()
            .map_err(|e| ctx.err(e))?;
        rows
    };
    for (version, stored) in &applied {
        let Some(m) = migrations.get(*version as usize - 1) else {
            return Err(DbError::new(
                ErrorCode::Migration,
                format!("La base de datos de «{scope}» está en la versión {version}, más nueva que este código"),
            ));
        };
        if *stored != checksum(&m.sql) {
            return Err(DbError::new(
                ErrorCode::Migration,
                format!("La migración {version} de «{scope}» fue modificada tras aplicarse"),
            ));
        }
    }

    let mut done = Vec::new();
    for m in &migrations[applied.len()..] {
        ctx.internal();
        ctx.conn.execute_batch("BEGIN IMMEDIATE").map_err(|e| ctx.err(e))?;
        let outcome = (|| -> DbResult<()> {
            match prefix {
                Some(prefix) => {
                    let before = object_names(ctx)?;
                    ctx.migration(prefix);
                    run_batch(ctx, &m.sql.replace("{{ns}}", prefix))?;
                    audit_module_migration(ctx, scope, prefix, &before)?;
                }
                None => {
                    ctx.internal();
                    ctx.conn.execute_batch(&m.sql).map_err(|e| ctx.err(e))?;
                }
            }
            ctx.internal();
            ctx.conn
                .execute(
                    "INSERT INTO nexus_migrations (scope, version, name, checksum, applied_at)
                     VALUES (?1, ?2, ?3, ?4, strftime('%Y-%m-%dT%H:%M:%fZ','now'))",
                    rusqlite::params![scope, m.version, m.name, checksum(&m.sql)],
                )
                .map_err(|e| ctx.err(e))?;
            Ok(())
        })();
        ctx.internal();
        match outcome {
            Ok(()) => ctx.conn.execute_batch("COMMIT").map_err(|e| ctx.err(e))?,
            Err(e) => {
                let _ = ctx.conn.execute_batch("ROLLBACK");
                return Err(match e.code {
                    ErrorCode::Sql => DbError::new(ErrorCode::Migration, format!("Migración {} de «{scope}» falló: {}", m.version, e.message)),
                    _ => e,
                });
            }
        }
        done.push(m.version);
    }
    Ok(done)
}
