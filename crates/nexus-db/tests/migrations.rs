mod common;
use common::*;
use nexus_db::{ErrorCode, NexusDb};
use rusqlite::Connection;
use serde_json::json;

fn table_exists(path: &std::path::Path, name: &str) -> bool {
    let c = Connection::open(path).unwrap();
    c.query_row("SELECT count(*) FROM sqlite_master WHERE name = ?1", [name], |r| r.get::<_, i64>(0)).unwrap() > 0
}

fn applied(path: &std::path::Path, scope: &str) -> Vec<i64> {
    let c = Connection::open(path).unwrap();
    let mut s = c.prepare("SELECT version FROM nexus_migrations WHERE scope = ?1 ORDER BY version").unwrap();
    s.query_map([scope], |r| r.get(0)).unwrap().map(|x| x.unwrap()).collect()
}

#[test]
fn las_migraciones_se_aplican_una_vez_y_son_idempotentes_entre_arranques() {
    let dir = TempDir::new();
    {
        let db = NexusDb::open(&dir.db_path()).unwrap();
        let core = db.claim_core_session().unwrap();
        let t = db.register_module(&core, "music", &tracks_migrations()).unwrap();
        db.module_execute(&t, "INSERT INTO {{ns}}tracks (title) VALUES ('persistente')", &[]).unwrap();
    }
    // segundo arranque: no reaplica ni pierde datos
    let db = NexusDb::open(&dir.db_path()).unwrap();
    let core = db.claim_core_session().unwrap();
    let t = db.register_module(&core, "music", &tracks_migrations()).unwrap();
    let rows = db.module_query(&t, "SELECT title FROM {{ns}}tracks", &[]).unwrap();
    assert_eq!(rows.len(), 1);
    assert_eq!(rows[0]["title"], json!("persistente"));
    assert_eq!(applied(&dir.db_path(), "music"), vec![1]);
    assert_eq!(applied(&dir.db_path(), "core"), vec![1]);
}

#[test]
fn las_migraciones_nuevas_se_aplican_incrementalmente() {
    let dir = TempDir::new();
    let v1 = tracks_migrations();
    {
        let db = NexusDb::open(&dir.db_path()).unwrap();
        let core = db.claim_core_session().unwrap();
        let t = db.register_module(&core, "music", &v1).unwrap();
        db.module_execute(&t, "INSERT INTO {{ns}}tracks (title) VALUES ('a')", &[]).unwrap();
    }
    let mut v2 = v1.clone();
    v2.push(mig(2, "plays", "ALTER TABLE {{ns}}tracks ADD COLUMN plays INTEGER NOT NULL DEFAULT 0;
                              CREATE TABLE {{ns}}history (track INTEGER REFERENCES {{ns}}tracks(id), at TEXT);
                              UPDATE {{ns}}tracks SET plays = 5;"));
    let db = NexusDb::open(&dir.db_path()).unwrap();
    let core = db.claim_core_session().unwrap();
    let t = db.register_module(&core, "music", &v2).unwrap();
    let rows = db.module_query(&t, "SELECT plays FROM {{ns}}tracks", &[]).unwrap();
    assert_eq!(rows[0]["plays"], json!(5));
    assert_eq!(applied(&dir.db_path(), "music"), vec![1, 2]);
}

#[test]
fn rechaza_huecos_repeticiones_y_migraciones_vacias() {
    let f = fixture();
    for ms in [
        vec![mig(2, "x", "CREATE TABLE {{ns}}t (id INTEGER)")],
        vec![mig(1, "a", "CREATE TABLE {{ns}}t (id INTEGER)"), mig(1, "b", "CREATE TABLE {{ns}}u (id INTEGER)")],
        vec![mig(1, "a", "CREATE TABLE {{ns}}t (id INTEGER)"), mig(3, "c", "CREATE TABLE {{ns}}u (id INTEGER)")],
        vec![mig(1, "", "CREATE TABLE {{ns}}t (id INTEGER)")],
        vec![mig(1, "a", "   ")],
    ] {
        assert_code(f.db.register_module(&f.core, "music", &ms), ErrorCode::Migration);
    }
}

#[test]
fn detecta_migraciones_editadas_tras_aplicarse() {
    let dir = TempDir::new();
    {
        let db = NexusDb::open(&dir.db_path()).unwrap();
        let core = db.claim_core_session().unwrap();
        db.register_module(&core, "music", &tracks_migrations()).unwrap();
    }
    let mut edited = tracks_migrations();
    edited[0].sql.push_str(" -- editada");
    let db = NexusDb::open(&dir.db_path()).unwrap();
    let core = db.claim_core_session().unwrap();
    let e = assert_code(db.register_module(&core, "music", &edited), ErrorCode::Migration);
    assert!(e.message.contains("modificada"), "{}", e.message);
}

#[test]
fn detecta_una_base_de_datos_mas_nueva_que_el_codigo() {
    let dir = TempDir::new();
    {
        let db = NexusDb::open(&dir.db_path()).unwrap();
        let core = db.claim_core_session().unwrap();
        let mut ms = tracks_migrations();
        ms.push(mig(2, "extra", "CREATE TABLE {{ns}}extra (id INTEGER)"));
        db.register_module(&core, "music", &ms).unwrap();
    }
    let db = NexusDb::open(&dir.db_path()).unwrap();
    let core = db.claim_core_session().unwrap();
    let e = assert_code(db.register_module(&core, "music", &tracks_migrations()), ErrorCode::Migration);
    assert!(e.message.contains("más nueva"), "{}", e.message);
}

#[test]
fn una_migracion_fallida_se_revierte_por_completo() {
    let dir = TempDir::new();
    let db = NexusDb::open(&dir.db_path()).unwrap();
    let core = db.claim_core_session().unwrap();
    let bad = vec![mig(1, "mala", "CREATE TABLE {{ns}}a (id INTEGER); CREATE TABLE {{ns}}b (id INTEGER); ESTO NO ES SQL;")];
    assert_code(db.register_module(&core, "music", &bad), ErrorCode::Migration);
    assert!(!table_exists(&dir.db_path(), "m_music__a"), "la primera sentencia debía revertirse");
    assert!(applied(&dir.db_path(), "music").is_empty());
    // y el módulo puede registrarse después con una migración correcta
    db.register_module(&core, "music", &tracks_migrations()).unwrap();
}

#[test]
fn una_migracion_que_toca_tablas_ajenas_se_rechaza_y_revierte() {
    let dir = TempDir::new();
    let db = NexusDb::open(&dir.db_path()).unwrap();
    let core = db.claim_core_session().unwrap();
    db.register_module(&core, "academy", &tracks_migrations()).unwrap();
    for (i, sql) in [
        "CREATE TABLE {{ns}}ok (id INTEGER); DROP TABLE m_academy__tracks;",
        "CREATE TABLE {{ns}}ok (id INTEGER); DELETE FROM m_academy__tracks;",
        "CREATE TABLE {{ns}}ok (id INTEGER); DROP TABLE nexus_kv;",
        "CREATE TABLE {{ns}}ok (id INTEGER); UPDATE nexus_migrations SET checksum = 'x';",
        "CREATE TABLE {{ns}}ok (id INTEGER); CREATE INDEX {{ns}}i ON m_academy__tracks(title);",
        "CREATE TABLE {{ns}}ok (id INTEGER); CREATE TABLE intruso (id INTEGER);",
        "CREATE TABLE {{ns}}ok (id INTEGER); ATTACH DATABASE ':memory:' AS x;",
        "CREATE TABLE {{ns}}ok (id INTEGER); PRAGMA foreign_keys = OFF;",
        "CREATE TABLE {{ns}}ok (id INTEGER); CREATE TEMP TABLE t (id INTEGER);",
        "CREATE TABLE {{ns}}ok (id INTEGER); ALTER TABLE m_academy__tracks ADD COLUMN x TEXT;",
        "CREATE TABLE {{ns}}ok (id INTEGER); CREATE TABLE {{ns}}c AS SELECT * FROM sqlite_master;",
        "CREATE TABLE {{ns}}ok (id INTEGER); CREATE TABLE {{ns}}c AS SELECT * FROM m_academy__tracks;",
        "CREATE TABLE {{ns}}ok (id INTEGER); COMMIT;",
    ]
    .iter()
    .enumerate()
    {
        let id = format!("spy{i}");
        let r = db.register_module(&core, &id, &[mig(1, "m", sql)]);
        assert_code(r, ErrorCode::NamespaceViolation);
        assert!(!table_exists(&dir.db_path(), &format!("m_spy{i}__ok")), "debía revertirse: {sql}");
    }
    // la academia no sufrió daños
    let t = db.register_module(&core, "academy2", &tracks_migrations()).unwrap();
    drop(t);
    assert!(table_exists(&dir.db_path(), "m_academy__tracks"));
    assert!(table_exists(&dir.db_path(), "nexus_kv"));
    assert_eq!(applied(&dir.db_path(), "core"), vec![1]);
}

#[test]
fn renombrar_hacia_el_espacio_de_otro_modulo_se_detecta_en_la_auditoria() {
    let dir = TempDir::new();
    let db = NexusDb::open(&dir.db_path()).unwrap();
    let core = db.claim_core_session().unwrap();
    let r = db.register_module(
        &core,
        "spy",
        &[mig(1, "r", "CREATE TABLE {{ns}}t (id INTEGER); ALTER TABLE {{ns}}t RENAME TO m_academy__tracks;")],
    );
    assert_code(r, ErrorCode::NamespaceViolation);
    assert!(!table_exists(&dir.db_path(), "m_academy__tracks"));
    assert!(!table_exists(&dir.db_path(), "m_spy__t"));
}

#[test]
fn las_claves_foraneas_hacia_tablas_ajenas_se_rechazan() {
    let f = fixture();
    f.module("academy");
    let r = f.db.register_module(
        &f.core,
        "spy",
        &[mig(1, "fk", "CREATE TABLE {{ns}}t (id INTEGER PRIMARY KEY, ref INTEGER REFERENCES m_academy__tracks(id) ON DELETE RESTRICT)")],
    );
    let e = assert_code(r, ErrorCode::NamespaceViolation);
    assert!(e.message.contains("clave foránea"), "{}", e.message);
}

#[test]
fn migraciones_con_indices_unicos_y_restricciones_funcionan() {
    let f = fixture();
    let t = f
        .db
        .register_module(
            &f.core,
            "music",
            &[mig(
                1,
                "u",
                "CREATE TABLE {{ns}}t (id INTEGER PRIMARY KEY, path TEXT NOT NULL UNIQUE, n INTEGER CHECK (n >= 0));
                 CREATE UNIQUE INDEX {{ns}}t_n ON {{ns}}t(n) WHERE n IS NOT NULL;
                 CREATE TRIGGER {{ns}}t_ai AFTER INSERT ON {{ns}}t BEGIN UPDATE {{ns}}t SET n = coalesce(n, 0) WHERE id = new.id; END;
                 CREATE VIEW {{ns}}v AS SELECT path FROM {{ns}}t;",
            )],
        )
        .unwrap();
    f.db.module_execute(&t, "INSERT INTO {{ns}}t (path) VALUES ('a')", &[]).unwrap();
    assert!(f.db.module_execute(&t, "INSERT INTO {{ns}}t (path) VALUES ('a')", &[]).is_err(), "UNIQUE");
    assert_eq!(f.db.module_query(&t, "SELECT path FROM {{ns}}v", &[]).unwrap().len(), 1);
    assert_eq!(f.db.module_query(&t, "SELECT n FROM {{ns}}t", &[]).unwrap()[0]["n"], json!(0));
}

#[test]
fn el_core_persiste_configuracion_entre_arranques() {
    let dir = TempDir::new();
    {
        let db = NexusDb::open(&dir.db_path()).unwrap();
        let core = db.claim_core_session().unwrap();
        db.core_kv_set(&core, "core", "config", &json!({"appearance": {"themeId": "nexus-dusk"}})).unwrap();
        db.core_kv_set(&core, "settings:music", "volume", &json!(0.4)).unwrap();
    }
    let db = NexusDb::open(&dir.db_path()).unwrap();
    let core = db.claim_core_session().unwrap();
    assert_eq!(
        db.core_kv_get(&core, "core", "config").unwrap(),
        Some(json!({"appearance": {"themeId": "nexus-dusk"}}))
    );
    assert_eq!(db.core_kv_get(&core, "settings:music", "volume").unwrap(), Some(json!(0.4)));
    assert_eq!(db.core_kv_get(&core, "core", "no-existe").unwrap(), None);
}
