mod common;
use common::*;
use nexus_db::{ipc, ErrorCode, NexusDb};
use serde_json::json;

#[test]
fn el_despacho_replica_el_contrato_del_frontend() {
    let db = NexusDb::open_in_memory().unwrap();
    let core = ipc::dispatch(&db, "db_claim_core_session", &json!({})).unwrap();
    let core = core.as_str().unwrap().to_string();
    let tok = ipc::dispatch(
        &db,
        "db_register_module",
        &json!({"coreToken": core, "moduleId": "music", "migrations": [{"version":1,"name":"t","sql":"CREATE TABLE {{ns}}t (id INTEGER PRIMARY KEY, v TEXT)"}]}),
    )
    .unwrap();
    let tok = tok.as_str().unwrap().to_string();
    let r = ipc::dispatch(&db, "db_module_execute", &json!({"token": tok, "sql": "INSERT INTO {{ns}}t (v) VALUES (?)", "params": ["x"]})).unwrap();
    assert_eq!(r, json!({"changes": 1}));
    let rows = ipc::dispatch(&db, "db_module_query", &json!({"token": tok, "sql": "SELECT v FROM {{ns}}t", "params": []})).unwrap();
    assert_eq!(rows, json!([{"v": "x"}]));
    // un argumento ausente o mal nombrado (snake_case en lugar de camelCase) se rechaza
    let e = ipc::dispatch(&db, "db_core_kv_get", &json!({"core_token": core, "scope": "core", "key": "k"})).unwrap_err();
    assert_eq!(e.code, ErrorCode::InvalidArgument);
    assert_code(ipc::dispatch(&db, "no_existe", &json!({})), ErrorCode::InvalidArgument);
}

#[test]
fn todos_los_comandos_declarados_estan_despachados() {
    let db = NexusDb::open_in_memory().unwrap();
    for cmd in ipc::COMMANDS {
        // con argumentos vacíos ningún comando válido puede responder "desconocido"
        let r = ipc::dispatch(&db, cmd, &json!({}));
        if let Err(e) = r {
            assert!(!e.message.starts_with("Comando desconocido"), "{cmd} no está despachado");
        }
    }
}
