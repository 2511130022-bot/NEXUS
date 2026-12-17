mod common;
use common::*;
use nexus_db::{DbOptions, ErrorCode, NexusDb};
use serde_json::json;

#[test]
fn la_sesion_del_core_solo_se_reclama_una_vez_por_carga() {
    let db = NexusDb::open_in_memory().unwrap();
    let first = db.claim_core_session().unwrap();
    assert_eq!(first.len(), 64);
    assert_code(db.claim_core_session(), ErrorCode::Unauthorized);
    // al recargar la página el host invalida todo y el Core puede reclamar de nuevo
    db.reset_sessions();
    let second = db.claim_core_session().unwrap();
    assert_ne!(first, second);
    assert_code(db.core_kv_get(&first, "core", "x"), ErrorCode::Unauthorized);
}

#[test]
fn solo_el_core_registra_modulos_y_cada_id_una_vez() {
    let f = fixture();
    assert_code(f.db.register_module("falso", "music", &tracks_migrations()), ErrorCode::Unauthorized);
    let t = f.module("music");
    assert_code(f.db.register_module(&f.core, "music", &tracks_migrations()), ErrorCode::Unauthorized);
    // un módulo no puede registrar a otro usando su propio token
    assert_code(f.db.register_module(&t, "otro", &tracks_migrations()), ErrorCode::Unauthorized);
}

#[test]
fn recargar_invalida_los_tokens_de_modulo() {
    let f = fixture();
    let t = f.module("music");
    f.db.module_query(&t, "SELECT 1", &[]).unwrap();
    f.db.reset_sessions();
    assert_code(f.db.module_query(&t, "SELECT 1", &[]), ErrorCode::Unauthorized);
    // tras la recarga el Core vuelve a registrar el módulo (las migraciones ya estaban aplicadas)
    let core = f.db.claim_core_session().unwrap();
    let t2 = f.db.register_module(&core, "music", &tracks_migrations()).unwrap();
    assert_ne!(t, t2);
    f.db.module_query(&t2, "SELECT * FROM {{ns}}tracks", &[]).unwrap();
}

#[test]
fn valida_los_ids_de_modulo() {
    let f = fixture();
    for id in ["core", "nexus", "A", "a", "Music", "mu__sic", "music-", "-music", "mu--sic", "1music", "mu sic", "música", "x'; DROP TABLE nexus_kv; --"] {
        assert_code(f.db.register_module(&f.core, id, &tracks_migrations()), ErrorCode::InvalidArgument);
    }
    f.db.register_module(&f.core, "my-module2", &tracks_migrations()).unwrap();
}

#[test]
fn el_kv_de_modulo_esta_aislado_y_limitado() {
    let f = fixture();
    let a = f.module("music");
    let b = f.module("academy");
    f.db.module_kv_set(&a, "volume", &json!(0.7)).unwrap();
    f.db.module_kv_set(&a, "volume", &json!(0.9)).unwrap();
    assert_eq!(f.db.module_kv_get(&a, "volume").unwrap(), Some(json!(0.9)));
    assert_eq!(f.db.module_kv_get(&b, "volume").unwrap(), None);
    assert_eq!(f.db.module_kv_keys(&a).unwrap(), vec!["volume".to_string()]);
    assert!(f.db.module_kv_keys(&b).unwrap().is_empty());
    f.db.module_kv_delete(&a, "volume").unwrap();
    assert_eq!(f.db.module_kv_get(&a, "volume").unwrap(), None);
    assert_code(f.db.module_kv_set(&a, "", &json!(1)), ErrorCode::InvalidArgument);
    assert_code(f.db.module_kv_set(&a, &"k".repeat(257), &json!(1)), ErrorCode::InvalidArgument);
    assert_code(f.db.module_kv_get("falso", "k"), ErrorCode::Unauthorized);
}

#[test]
fn el_kv_rechaza_valores_enormes() {
    let f = fixture_with(DbOptions { max_kv_value_bytes: 100, ..DbOptions::default() });
    let a = f.module("music");
    assert_code(f.db.module_kv_set(&a, "big", &json!("x".repeat(200))), ErrorCode::LimitExceeded);
    f.db.module_kv_set(&a, "ok", &json!("x".repeat(50))).unwrap();
}

#[test]
fn el_core_solo_usa_ambitos_core_y_settings() {
    let f = fixture();
    let a = f.module("music");
    f.db.module_kv_set(&a, "secreto", &json!("privado")).unwrap();
    f.db.core_kv_set(&f.core, "core", "k", &json!(1)).unwrap();
    f.db.core_kv_set(&f.core, "settings:music", "k", &json!(2)).unwrap();
    for scope in ["module:music", "module:", "settings:", "settings:Bad Id", "otro", "core2"] {
        assert_code(f.db.core_kv_get(&f.core, scope, "secreto"), ErrorCode::InvalidArgument);
        assert_code(f.db.core_kv_set(&f.core, scope, "x", &json!(1)), ErrorCode::InvalidArgument);
    }
    // los ámbitos son independientes
    assert_eq!(f.db.core_kv_get(&f.core, "core", "k").unwrap(), Some(json!(1)));
    assert_eq!(f.db.core_kv_get(&f.core, "settings:music", "k").unwrap(), Some(json!(2)));
    assert_eq!(f.db.core_kv_keys(&f.core, "core").unwrap(), vec!["k".to_string()]);
    f.db.core_kv_delete(&f.core, "core", "k").unwrap();
    assert_eq!(f.db.core_kv_get(&f.core, "core", "k").unwrap(), None);
}

#[test]
fn el_sql_de_un_modulo_no_alcanza_el_kv_de_otros() {
    let f = fixture();
    let a = f.module("music");
    f.db.module_kv_set(&a, "k", &json!("v")).unwrap();
    let b = f.module("academy");
    assert_code(f.db.module_query(&b, "SELECT * FROM nexus_kv", &[]), ErrorCode::NamespaceViolation);
}

#[test]
fn varios_hilos_pueden_usar_la_base_a_la_vez() {
    use std::sync::Arc;
    let f = fixture();
    let t = f.module("music");
    let db = Arc::new(f.db);
    let handles: Vec<_> = (0..8)
        .map(|i| {
            let db = Arc::clone(&db);
            let t = t.clone();
            std::thread::spawn(move || {
                for j in 0..25 {
                    db.module_execute(&t, "INSERT INTO {{ns}}tracks (title) VALUES (?)", &[json!(format!("{i}-{j}"))]).unwrap();
                }
            })
        })
        .collect();
    for h in handles {
        h.join().unwrap();
    }
    let n = db.module_query(&t, "SELECT count(*) AS n FROM {{ns}}tracks", &[]).unwrap();
    assert_eq!(n[0]["n"], json!(200));
}
