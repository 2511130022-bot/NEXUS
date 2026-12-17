//! Guardián de aislamiento: se instala como *autorizador* de SQLite, de modo que es el propio
//! motor quien consulta, al preparar CADA sentencia, qué tablas/índices/funciones va a tocar.
//! No analiza texto SQL: decide sobre las acciones reales que SQLite va a realizar.
use rusqlite::hooks::{AuthAction, AuthContext, Authorization};
use std::collections::HashSet;
use std::time::Instant;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Mode {
    /// Nada permitido. Estado en reposo: cualquier uso fuera de la API se rechaza.
    Locked,
    /// Código del propio backend (migraciones del Core, KV, auditorías).
    Internal,
    /// Migraciones de un módulo: DDL y DML solo sobre su prefijo.
    Migration,
    /// Consultas en tiempo de ejecución de un módulo: solo DML sobre su prefijo.
    Runtime,
}

pub(crate) struct GuardState {
    pub mode: Mode,
    /// Prefijo del módulo en minúsculas (`m_music__`).
    pub prefix: String,
    pub deadline: Option<Instant>,
    /// Banderas por sentencia: se reinician con `begin_statement`.
    ddl_seen: bool,
    select_seen: bool,
    denial: Option<String>,
    /// `Read` sin columna sobre nombres ajenos (típico de `count(*)`): ambiguo entre una tabla real
    /// ajena (prohibido) y un CTE (legítimo). Se resuelve al terminar de preparar la sentencia.
    pending_reads: Vec<String>,
    /// Nombres que SQLite ha usado como *accessor* de un `Select` (CTE, vistas, subconsultas).
    cte_names: HashSet<String>,
}

impl GuardState {
    pub fn new() -> Self {
        Self {
            mode: Mode::Locked,
            prefix: String::new(),
            deadline: None,
            ddl_seen: false,
            select_seen: false,
            denial: None,
            pending_reads: Vec::new(),
            cte_names: HashSet::new(),
        }
    }

    pub fn begin_statement(&mut self) {
        self.ddl_seen = false;
        self.select_seen = false;
        self.denial = None;
        self.pending_reads.clear();
        self.cte_names.clear();
    }

    /// Debe llamarse tras preparar cada sentencia y ANTES de ejecutarla. Devuelve el motivo si
    /// alguna lectura ambigua resultó ser una tabla ajena y no un CTE.
    pub fn finish_prepare(&mut self) -> Option<String> {
        let pending = std::mem::take(&mut self.pending_reads);
        let offender = pending.into_iter().find(|name| !self.cte_names.contains(name));
        self.cte_names.clear();
        offender.map(|name| format!("lectura de «{name}» fuera del espacio del módulo (prefijo {})", self.prefix))
    }

    pub fn take_denial(&mut self) -> Option<String> {
        self.denial.take()
    }

    fn deny(&mut self, reason: String) -> Authorization {
        self.denial.get_or_insert(reason);
        Authorization::Deny
    }

    fn owns(&self, name: &str) -> bool {
        name.to_ascii_lowercase().starts_with(&self.prefix)
    }

    /// Índices automáticos de SQLite: `sqlite_autoindex_<tabla>_N`.
    fn owns_index(&self, name: &str) -> bool {
        let lower = name.to_ascii_lowercase();
        lower.starts_with(&self.prefix) || lower.starts_with(&format!("sqlite_autoindex_{}", self.prefix))
    }
}

const SCHEMA_TABLES: [&str; 4] = ["sqlite_master", "sqlite_schema", "sqlite_temp_master", "sqlite_temp_schema"];
const DENIED_FUNCTIONS: [&str; 1] = ["load_extension"];
/// Funciones de tabla que solo operan sobre sus argumentos.
const ALLOWED_TABLE_FUNCTIONS: [&str; 2] = ["json_each", "json_tree"];
/// Pragmas de solo lectura que SQLite/FTS5 consultan internamente.
const ALLOWED_PRAGMAS: [&str; 1] = ["data_version"];
/// Módulos de tablas virtuales permitidos. `fts5` cubre búsqueda de texto (p. ej. biblioteca).
const ALLOWED_VTABLE_MODULES: [&str; 1] = ["fts5"];

fn is_schema_table(name: &str) -> bool {
    SCHEMA_TABLES.iter().any(|t| t.eq_ignore_ascii_case(name))
}

pub(crate) fn decide(state: &mut GuardState, ctx: &AuthContext<'_>) -> Authorization {
    match state.mode {
        Mode::Internal => return Authorization::Allow,
        Mode::Locked => return state.deny("acceso a la base de datos sin sesión activa".into()),
        Mode::Migration | Mode::Runtime => {}
    }
    let migration = state.mode == Mode::Migration;
    let prefix = state.prefix.clone();
    let outside = |what: &str, name: &str| format!("{what} «{name}» fuera del espacio del módulo (prefijo {prefix})");

    match ctx.action {
        AuthAction::Select => {
            state.select_seen = true;
            if let Some(accessor) = ctx.accessor {
                state.cte_names.insert(accessor.to_ascii_lowercase());
            }
            Authorization::Allow
        }
        AuthAction::Pragma { pragma_name, pragma_value: None }
            if ALLOWED_PRAGMAS.iter().any(|p| p.eq_ignore_ascii_case(pragma_name)) =>
        {
            Authorization::Allow
        }
        AuthAction::Recursive => Authorization::Allow,
        AuthAction::Function { function_name } => {
            if DENIED_FUNCTIONS.iter().any(|f| f.eq_ignore_ascii_case(function_name)) {
                state.deny(format!("la función «{function_name}» no está permitida"))
            } else {
                Authorization::Allow
            }
        }
        AuthAction::Read { table_name, column_name } => {
            if state.owns(table_name) {
                Authorization::Allow
            } else if migration
                && is_schema_table(table_name)
                && state.ddl_seen
                && !state.select_seen
                && ctx.accessor.is_none()
            {
                // Lecturas internas de SQLite durante ALTER/CREATE; nunca dentro de un SELECT.
                Authorization::Allow
            } else if ALLOWED_TABLE_FUNCTIONS.iter().any(|f| f.eq_ignore_ascii_case(table_name)) {
                Authorization::Allow
            } else if column_name.is_empty() && ctx.database_name.is_none() {
                // count(*) sobre un nombre ajeno: ¿CTE o tabla real? Se decide en `finish_prepare`.
                state.pending_reads.push(table_name.to_ascii_lowercase());
                Authorization::Allow
            } else {
                state.deny(outside("lectura de", table_name))
            }
        }
        AuthAction::Insert { table_name }
        | AuthAction::Update { table_name, .. }
        | AuthAction::Delete { table_name } => {
            if state.owns(table_name) || (migration && is_schema_table(table_name)) {
                // Escribir en sqlite_master a mano lo rechaza el propio SQLite (modo defensivo).
                Authorization::Allow
            } else {
                state.deny(outside("escritura en", table_name))
            }
        }
        // ---- DDL: solo en migraciones ----
        AuthAction::CreateTable { table_name }
        | AuthAction::DropTable { table_name }
        | AuthAction::AlterTable { table_name, .. } => ddl(state, migration, table_name, state.owns(table_name)),
        AuthAction::CreateView { view_name } | AuthAction::DropView { view_name } => {
            ddl(state, migration, view_name, state.owns(view_name))
        }
        AuthAction::CreateIndex { index_name, table_name } | AuthAction::DropIndex { index_name, table_name } => {
            let ok = state.owns(table_name) && state.owns_index(index_name);
            ddl(state, migration, index_name, ok)
        }
        AuthAction::CreateTrigger { trigger_name, table_name }
        | AuthAction::DropTrigger { trigger_name, table_name } => {
            let ok = state.owns(table_name) && state.owns(trigger_name);
            ddl(state, migration, trigger_name, ok)
        }
        AuthAction::CreateVtable { table_name, module_name } => {
            let ok = state.owns(table_name)
                && ALLOWED_VTABLE_MODULES.iter().any(|m| m.eq_ignore_ascii_case(module_name));
            ddl(state, migration, table_name, ok)
        }
        AuthAction::DropVtable { table_name, .. } => ddl(state, migration, table_name, state.owns(table_name)),
        AuthAction::Reindex { index_name } => ddl(state, migration, index_name, state.owns_index(index_name)),
        // Todo lo demás (PRAGMA, ATTACH, transacciones, ANALYZE, objetos TEMP, acciones nuevas): denegado.
        other => state.deny(format!("sentencia no permitida a módulos: {other:?}")),
    }
}

fn ddl(state: &mut GuardState, migration: bool, name: &str, owned: bool) -> Authorization {
    if !migration {
        return state.deny(format!("DDL «{name}» solo se permite en migraciones"));
    }
    if !owned {
        let prefix = state.prefix.clone();
        return state.deny(format!("objeto «{name}» fuera del espacio del módulo (prefijo {prefix})"));
    }
    state.ddl_seen = true;
    Authorization::Allow
}
