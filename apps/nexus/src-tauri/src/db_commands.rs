//! Comandos Tauri sobre `nexus-db`. Son una capa fina: toda la lógica de seguridad vive en el
//! crate `nexus-db` (probado sin Tauri). Los argumentos llegan en camelCase desde JavaScript y
//! Tauri los convierte a snake_case (`coreToken` -> `core_token`).
use nexus_db::{DbError, ExecuteResult, Migration, NexusDb, Row};
use serde_json::Value;
use std::sync::Arc;
use tauri::State;

pub type SharedDb = Arc<NexusDb>;

/// Ejecuta la operación en un hilo de bloqueo: SQLite es síncrono y no debe frenar el runtime.
async fn run<T, F>(db: State<'_, SharedDb>, f: F) -> Result<T, DbError>
where
    T: Send + 'static,
    F: FnOnce(&NexusDb) -> Result<T, DbError> + Send + 'static,
{
    let db = Arc::clone(db.inner());
    tauri::async_runtime::spawn_blocking(move || f(&db))
        .await
        .map_err(|e| DbError::internal(format!("tarea de base de datos abortada: {e}")))?
}

#[tauri::command]
pub async fn db_claim_core_session(db: State<'_, SharedDb>) -> Result<String, DbError> {
    run(db, |d| d.claim_core_session()).await
}

#[tauri::command]
pub async fn db_register_module(
    db: State<'_, SharedDb>,
    core_token: String,
    module_id: String,
    migrations: Vec<Migration>,
) -> Result<String, DbError> {
    run(db, move |d| d.register_module(&core_token, &module_id, &migrations)).await
}

#[tauri::command]
pub async fn db_module_execute(
    db: State<'_, SharedDb>,
    token: String,
    sql: String,
    params: Vec<Value>,
) -> Result<ExecuteResult, DbError> {
    run(db, move |d| d.module_execute(&token, &sql, &params)).await
}

#[tauri::command]
pub async fn db_module_query(
    db: State<'_, SharedDb>,
    token: String,
    sql: String,
    params: Vec<Value>,
) -> Result<Vec<Row>, DbError> {
    run(db, move |d| d.module_query(&token, &sql, &params)).await
}

#[tauri::command]
pub async fn db_module_kv_get(db: State<'_, SharedDb>, token: String, key: String) -> Result<Option<Value>, DbError> {
    run(db, move |d| d.module_kv_get(&token, &key)).await
}

#[tauri::command]
pub async fn db_module_kv_set(db: State<'_, SharedDb>, token: String, key: String, value: Value) -> Result<(), DbError> {
    run(db, move |d| d.module_kv_set(&token, &key, &value)).await
}

#[tauri::command]
pub async fn db_module_kv_delete(db: State<'_, SharedDb>, token: String, key: String) -> Result<(), DbError> {
    run(db, move |d| d.module_kv_delete(&token, &key)).await
}

#[tauri::command]
pub async fn db_module_kv_keys(db: State<'_, SharedDb>, token: String) -> Result<Vec<String>, DbError> {
    run(db, move |d| d.module_kv_keys(&token)).await
}

#[tauri::command]
pub async fn db_core_kv_get(
    db: State<'_, SharedDb>,
    core_token: String,
    scope: String,
    key: String,
) -> Result<Option<Value>, DbError> {
    run(db, move |d| d.core_kv_get(&core_token, &scope, &key)).await
}

#[tauri::command]
pub async fn db_core_kv_set(
    db: State<'_, SharedDb>,
    core_token: String,
    scope: String,
    key: String,
    value: Value,
) -> Result<(), DbError> {
    run(db, move |d| d.core_kv_set(&core_token, &scope, &key, &value)).await
}
