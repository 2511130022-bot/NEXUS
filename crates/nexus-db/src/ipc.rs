//! Despacho por nombre de comando con los mismos argumentos (camelCase) que recibe el frontend.
//!
//! Los comandos de Tauri (`apps/nexus/src-tauri/src/db_commands.rs`) usan la deserialización
//! tipada de Tauri; este módulo replica el contrato para poder probar el cliente TypeScript
//! contra el código Rust real sin levantar una ventana (ver `bin/nexus-db-harness.rs`).
use crate::{DbError, DbResult, Migration, NexusDb};
use serde_json::Value;

fn text(args: &Value, name: &str) -> DbResult<String> {
    args.get(name)
        .and_then(Value::as_str)
        .map(str::to_owned)
        .ok_or_else(|| DbError::invalid(format!("Falta el argumento «{name}» (texto)")))
}

fn params(args: &Value) -> DbResult<Vec<Value>> {
    match args.get("params") {
        Some(Value::Array(a)) => Ok(a.clone()),
        _ => Err(DbError::invalid("Falta el argumento «params» (lista)")),
    }
}

fn to_json<T: serde::Serialize>(v: T) -> DbResult<Value> {
    serde_json::to_value(v).map_err(|e| DbError::internal(e.to_string()))
}

/// Nombres de comando soportados, en el mismo orden que `generate_handler!`.
pub const COMMANDS: &[&str] = &[
    "db_claim_core_session",
    "db_register_module",
    "db_module_execute",
    "db_module_query",
    "db_module_kv_get",
    "db_module_kv_set",
    "db_module_kv_delete",
    "db_module_kv_keys",
    "db_core_kv_get",
    "db_core_kv_set",
];

pub fn dispatch(db: &NexusDb, cmd: &str, args: &Value) -> DbResult<Value> {
    match cmd {
        "db_claim_core_session" => to_json(db.claim_core_session()?),
        "db_register_module" => {
            let migrations: Vec<Migration> = serde_json::from_value(args.get("migrations").cloned().unwrap_or(Value::Null))
                .map_err(|e| DbError::invalid(format!("«migrations» inválido: {e}")))?;
            to_json(db.register_module(&text(args, "coreToken")?, &text(args, "moduleId")?, &migrations)?)
        }
        "db_module_execute" => to_json(db.module_execute(&text(args, "token")?, &text(args, "sql")?, &params(args)?)?),
        "db_module_query" => to_json(db.module_query(&text(args, "token")?, &text(args, "sql")?, &params(args)?)?),
        "db_module_kv_get" => to_json(db.module_kv_get(&text(args, "token")?, &text(args, "key")?)?),
        "db_module_kv_set" => {
            let value = args.get("value").cloned().unwrap_or(Value::Null);
            to_json(db.module_kv_set(&text(args, "token")?, &text(args, "key")?, &value)?)
        }
        "db_module_kv_delete" => to_json(db.module_kv_delete(&text(args, "token")?, &text(args, "key")?)?),
        "db_module_kv_keys" => to_json(db.module_kv_keys(&text(args, "token")?)?),
        "db_core_kv_get" => to_json(db.core_kv_get(&text(args, "coreToken")?, &text(args, "scope")?, &text(args, "key")?)?),
        "db_core_kv_set" => {
            let value = args.get("value").cloned().unwrap_or(Value::Null);
            to_json(db.core_kv_set(&text(args, "coreToken")?, &text(args, "scope")?, &text(args, "key")?, &value)?)
        }
        other => Err(DbError::invalid(format!("Comando desconocido: «{other}»"))),
    }
}
