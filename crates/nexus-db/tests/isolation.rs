mod common;
use common::*;
use nexus_db::{DbOptions, ErrorCode};
use serde_json::json;
use std::time::Duration;

fn two_modules() -> (Fixture, String, String) {
    let f = fixture();
    let a = f.module("music");
    let b = f.module("academy");
    f.db.module_execute(&a, "INSERT INTO {{ns}}tracks (title) VALUES (?)", &[json!("Aurora")]).unwrap();
    f.db.module_execute(&b, "INSERT INTO {{ns}}tracks (title) VALUES (?)", &[json!("Secreto de academy")]).unwrap();
    (f, a, b)
}

#[test]
fn un_modulo_opera_sobre_sus_propias_tablas() {
    let (f, a, _) = two_modules();
    let rows = f.db.module_query(&a, "SELECT id, title FROM {{ns}}tracks", &[]).unwrap();
    assert_eq!(rows.len(), 1);
    assert_eq!(rows[0]["title"], json!("Aurora"));
    let r = f.db.module_execute(&a, "UPDATE {{ns}}tracks SET title = ? WHERE id = ?", &[json!("Nuevo"), json!(1)]).unwrap();
    assert_eq!(r.changes, 1);
    // el prefijo literal propio también es válido
    f.db.module_query(&a, "SELECT * FROM m_music__tracks", &[]).unwrap();
    // RETURNING devuelve filas por query()
    let ret = f.db.module_query(&a, "INSERT INTO {{ns}}tracks (title) VALUES ('X') RETURNING id", &[]).unwrap();
    assert_eq!(ret.len(), 1);
    f.db.module_query(&a, "SELECT 1 AS uno", &[]).unwrap();
}

#[test]
fn un_modulo_no_ve_ni_modifica_tablas_de_otro() {
    let (f, a, _) = two_modules();
    for sql in [
        "SELECT * FROM m_academy__tracks",
        "SELECT title FROM {{ns}}tracks UNION ALL SELECT title FROM m_academy__tracks",
        "SELECT * FROM {{ns}}tracks WHERE id IN (SELECT id FROM m_academy__tracks)",
        "SELECT * FROM {{ns}}tracks a JOIN m_academy__tracks b ON a.id = b.id",
        "WITH x AS (SELECT * FROM m_academy__tracks) SELECT * FROM x",
    ] {
        assert_code(f.db.module_query(&a, sql, &[]), ErrorCode::NamespaceViolation);
    }
    for sql in [
        "INSERT INTO m_academy__tracks (title) VALUES ('hack')",
        "UPDATE m_academy__tracks SET title = 'hack'",
        "DELETE FROM m_academy__tracks",
        "INSERT INTO {{ns}}tracks (title) SELECT title FROM m_academy__tracks",
    ] {
        assert_code(f.db.module_execute(&a, sql, &[]), ErrorCode::NamespaceViolation);
    }
    let e = assert_code(f.db.module_query(&a, "SELECT * FROM m_academy__tracks", &[]), ErrorCode::NamespaceViolation);
    assert!(e.message.contains("m_academy__tracks") && e.message.contains("m_music__"), "{}", e.message);
}

#[test]
fn prefijos_parecidos_no_se_confunden() {
    let f = fixture();
    let a = f.module("aa");
    let _ab = f.module("aa-b"); // prefijo m_aa_b__ ; el de "aa" es m_aa__
    // "m_aa_b__tracks" empieza por "m_aa_" pero NO por "m_aa__"
    assert_code(f.db.module_query(&a, "SELECT * FROM m_aa_b__tracks", &[]), ErrorCode::NamespaceViolation);
    assert_code(f.db.module_query(&a, "SELECT count(*) FROM m_aa_b__tracks", &[]), ErrorCode::NamespaceViolation);
}

#[test]
fn nombres_con_mayusculas_no_evaden_el_aislamiento() {
    let (f, a, _) = two_modules();
    assert_code(f.db.module_query(&a, "SELECT * FROM M_ACADEMY__TRACKS", &[]), ErrorCode::NamespaceViolation);
    assert_code(f.db.module_query(&a, "SELECT * FROM \"m_academy__tracks\"", &[]), ErrorCode::NamespaceViolation);
    assert_code(f.db.module_query(&a, "SELECT * FROM main.m_academy__tracks", &[]), ErrorCode::NamespaceViolation);
}

#[test]
fn tablas_del_core_y_esquema_estan_vedadas() {
    let (f, a, _) = two_modules();
    f.db.core_kv_set(&f.core, "core", "config", &json!({"secreto": true})).unwrap();
    for sql in [
        "SELECT * FROM nexus_kv",
        "SELECT * FROM nexus_migrations",
        "SELECT * FROM sqlite_master",
        "SELECT * FROM sqlite_schema",
        "SELECT * FROM sqlite_temp_master",
        "SELECT name FROM pragma_table_info('m_academy__tracks')",
        "SELECT * FROM pragma_table_list",
        "SELECT * FROM pragma_database_list",
    ] {
        assert_code(f.db.module_query(&a, sql, &[]), ErrorCode::NamespaceViolation);
    }
    assert_code(f.db.module_execute(&a, "DELETE FROM nexus_kv", &[]), ErrorCode::NamespaceViolation);
    assert_code(f.db.module_execute(&a, "UPDATE nexus_migrations SET version = 99", &[]), ErrorCode::NamespaceViolation);
    assert_code(f.db.module_execute(&a, "INSERT INTO sqlite_master (name) VALUES ('x')", &[]), ErrorCode::NamespaceViolation);
}

#[test]
fn autoincrement_no_esta_soportado() {
    let f = fixture();
    let r = f.db.register_module(
        &f.core,
        "music",
        &[mig(1, "ai", "CREATE TABLE {{ns}}t (id INTEGER PRIMARY KEY AUTOINCREMENT, x TEXT)")],
    );
    assert_code(r, ErrorCode::NamespaceViolation);
}

#[test]
fn count_y_ctes_funcionan_pero_no_filtran_tablas_ajenas() {
    let (f, a, _) = two_modules();
    // legítimos
    let c = f.db.module_query(&a, "SELECT count(*) AS n FROM {{ns}}tracks", &[]).unwrap();
    assert_eq!(c[0]["n"], json!(1));
    f.db.module_query(&a, "WITH x AS (SELECT 1 AS a) SELECT count(*) FROM x", &[]).unwrap();
    f.db.module_query(&a, "WITH x AS (SELECT id FROM {{ns}}tracks) SELECT * FROM x", &[]).unwrap();
    f.db.module_query(&a, "WITH RECURSIVE c(n) AS (SELECT 1 UNION ALL SELECT n+1 FROM c WHERE n<5) SELECT count(*) FROM c", &[]).unwrap();
    f.db.module_query(&a, "SELECT count(*) FROM (SELECT 1 UNION SELECT 2) t", &[]).unwrap();
    f.db.module_query(&a, "SELECT value FROM json_each('[1,2,3]')", &[]).unwrap();
    // intentos de filtrar el número de filas / la existencia de tablas ajenas
    for sql in [
        "SELECT count(*) FROM m_academy__tracks",
        "SELECT count(*) FROM nexus_kv",
        "SELECT count(*) FROM sqlite_master",
        "SELECT count(*) FROM dbstat",
        "SELECT count(*) FROM pragma_table_list",
        "WITH x AS (SELECT 1) SELECT count(*) FROM x, m_academy__tracks",
    ] {
        assert_code(f.db.module_query(&a, sql, &[]), ErrorCode::NamespaceViolation);
    }
    // un CTE que sombrea el nombre de una tabla ajena solo ve sus propios datos
    let shadow = f
        .db
        .module_query(&a, "WITH m_academy__tracks AS (SELECT 7 AS v) SELECT v FROM m_academy__tracks", &[])
        .unwrap();
    assert_eq!(shadow[0]["v"], json!(7));
}

#[test]
fn sentencias_peligrosas_estan_prohibidas() {
    let (f, a, _) = two_modules();
    for sql in [
        "PRAGMA table_info(m_academy__tracks)",
        "PRAGMA foreign_keys = OFF",
        "PRAGMA writable_schema = ON",
        "ATTACH DATABASE ':memory:' AS otra",
        "ATTACH DATABASE '/tmp/x.db' AS otra",
        "DETACH DATABASE main",
        "BEGIN",
        "COMMIT",
        "ROLLBACK",
        "SAVEPOINT s1",
        "ANALYZE",
        "VACUUM",
        "SELECT load_extension('x')",
    ] {
        let r = f.db.module_execute(&a, sql, &[]);
        let q = f.db.module_query(&a, sql, &[]);
        assert!(r.is_err() && q.is_err(), "debía fallar: {sql}");
    }
    assert_code(f.db.module_execute(&a, "ATTACH DATABASE ':memory:' AS otra", &[]), ErrorCode::NamespaceViolation);
    assert_code(f.db.module_execute(&a, "PRAGMA foreign_keys = OFF", &[]), ErrorCode::NamespaceViolation);
    assert_code(f.db.module_execute(&a, "BEGIN", &[]), ErrorCode::NamespaceViolation);
    assert_code(f.db.module_query(&a, "SELECT load_extension('x')", &[]), ErrorCode::NamespaceViolation);
}

#[test]
fn en_tiempo_de_ejecucion_no_hay_ddl_ni_tablas_temporales() {
    let (f, a, _) = two_modules();
    for sql in [
        "CREATE TABLE {{ns}}nueva (id INTEGER)",
        "CREATE TABLE evil (id INTEGER)",
        "CREATE TEMP TABLE {{ns}}tmp (id INTEGER)",
        "CREATE TEMP TABLE tmp AS SELECT 1",
        "CREATE INDEX {{ns}}i2 ON {{ns}}tracks(rating)",
        "CREATE VIEW {{ns}}v AS SELECT * FROM {{ns}}tracks",
        "CREATE TRIGGER {{ns}}t AFTER INSERT ON {{ns}}tracks BEGIN SELECT 1; END",
        "DROP TABLE {{ns}}tracks",
        "ALTER TABLE {{ns}}tracks ADD COLUMN extra TEXT",
        "CREATE VIRTUAL TABLE {{ns}}f USING fts5(x)",
    ] {
        assert_code(f.db.module_execute(&a, sql, &[]), ErrorCode::NamespaceViolation);
    }
    // la tabla sigue intacta
    assert_eq!(f.db.module_query(&a, "SELECT * FROM {{ns}}tracks", &[]).unwrap().len(), 1);
}

#[test]
fn una_sola_sentencia_por_llamada_y_execute_no_devuelve_filas() {
    let (f, a, _) = two_modules();
    assert!(f.db.module_execute(&a, "DELETE FROM {{ns}}tracks; DELETE FROM m_academy__tracks", &[]).is_err());
    assert_eq!(f.db.module_query(&a, "SELECT * FROM {{ns}}tracks", &[]).unwrap().len(), 1, "no debe haberse ejecutado nada");
    assert_code(f.db.module_execute(&a, "SELECT 1", &[]), ErrorCode::InvalidArgument);
    assert_code(f.db.module_execute(&a, "   ", &[]), ErrorCode::InvalidArgument);
}

#[test]
fn vistas_y_triggers_no_sirven_de_puerta_trasera() {
    let f = fixture();
    let b = f.module("academy");
    f.db.module_execute(&b, "INSERT INTO {{ns}}tracks (title) VALUES ('privado')", &[]).unwrap();
    // La vista puede declararse (SQLite no lee su cuerpo al crearla), pero NO puede consultarse.
    let spy = f
        .db
        .register_module(
            &f.core,
            "spy",
            &[mig(1, "v", "CREATE TABLE {{ns}}t (id INTEGER PRIMARY KEY); CREATE VIEW {{ns}}v AS SELECT * FROM m_academy__tracks;")],
        )
        .expect("la creación de la vista no lee la tabla ajena");
    let e = assert_code(f.db.module_query(&spy, "SELECT * FROM {{ns}}v", &[]), ErrorCode::NamespaceViolation);
    assert!(e.message.contains("m_academy__tracks"));
    assert_code(f.db.module_query(&spy, "SELECT count(*) FROM {{ns}}v", &[]), ErrorCode::NamespaceViolation);
    // Trigger sobre tabla ajena: denegado siempre
    let t = f.db.register_module(
        &f.core,
        "spy2",
        &[mig(1, "t", "CREATE TABLE {{ns}}t (id INTEGER); CREATE TRIGGER {{ns}}tr AFTER INSERT ON m_academy__tracks BEGIN SELECT 1; END;")],
    );
    assert_code(t, ErrorCode::NamespaceViolation);
}

#[test]
fn un_trigger_propio_no_puede_leer_datos_ajenos() {
    let f = fixture();
    let b = f.module("academy");
    f.db.module_execute(&b, "INSERT INTO {{ns}}tracks (title) VALUES ('privado')", &[]).unwrap();
    let token = f
        .db
        .register_module(
            &f.core,
            "spy",
            &[mig(
                1,
                "t",
                "CREATE TABLE {{ns}}src (id INTEGER PRIMARY KEY);
                 CREATE TABLE {{ns}}loot (title TEXT);
                 CREATE TRIGGER {{ns}}steal AFTER INSERT ON {{ns}}src
                 BEGIN INSERT INTO {{ns}}loot SELECT title FROM m_academy__tracks; END;",
            )],
        )
        .expect("la creación del trigger no lee la tabla ajena");
    // al dispararse, el autorizador lo corta
    assert_code(f.db.module_execute(&token, "INSERT INTO {{ns}}src (id) VALUES (1)", &[]), ErrorCode::NamespaceViolation);
    assert!(f.db.module_query(&token, "SELECT * FROM {{ns}}loot", &[]).unwrap().is_empty());
}

#[test]
fn fts5_funciona_en_el_propio_espacio_y_no_lee_contenido_ajeno() {
    let f = fixture();
    let b = f.module("academy");
    f.db.module_execute(&b, "INSERT INTO {{ns}}tracks (title) VALUES ('palabra-secreta')", &[]).unwrap();
    let a = f
        .db
        .register_module(&f.core, "music", &[mig(1, "fts", "CREATE VIRTUAL TABLE {{ns}}search USING fts5(title);")])
        .unwrap();
    f.db.module_execute(&a, "INSERT INTO {{ns}}search (title) VALUES ('hola mundo')", &[]).unwrap();
    let rows = f.db.module_query(&a, "SELECT title FROM {{ns}}search WHERE {{ns}}search MATCH 'hola'", &[]).unwrap();
    assert_eq!(rows.len(), 1);
    // otros módulos de tablas virtuales no están permitidos
    assert_code(
        f.db.register_module(&f.core, "other", &[mig(1, "r", "CREATE VIRTUAL TABLE {{ns}}r USING rtree(id, a, b);")]),
        ErrorCode::NamespaceViolation,
    );
    // contenido externo apuntando a tabla ajena: la lectura interna del FTS también pasa por el autorizador
    let spy = f.db.register_module(
        &f.core,
        "spy",
        &[mig(1, "x", "CREATE VIRTUAL TABLE {{ns}}x USING fts5(title, content='m_academy__tracks', content_rowid='id');")],
    );
    let token = spy.expect("la creación del FTS no lee la tabla externa");
    // La consulta no devuelve contenido ajeno y las operaciones que sí lo leerían quedan denegadas.
    assert!(f.db.module_query(&token, "SELECT * FROM {{ns}}x WHERE {{ns}}x MATCH 'palabra'", &[]).unwrap().is_empty());
    assert_code(
        f.db.module_execute(&token, "INSERT INTO {{ns}}x({{ns}}x) VALUES('rebuild')", &[]),
        ErrorCode::NamespaceViolation,
    );
    assert_code(f.db.module_query(&token, "SELECT title FROM {{ns}}x", &[]), ErrorCode::NamespaceViolation);
}

#[test]
fn tokens_ajenos_o_inventados_se_rechazan() {
    let (f, a, _) = two_modules();
    assert_code(f.db.module_query("inventado", "SELECT 1", &[]), ErrorCode::Unauthorized);
    assert_code(f.db.module_query(&f.core, "SELECT 1", &[]), ErrorCode::Unauthorized);
    assert_code(f.db.core_kv_get(&a, "core", "x"), ErrorCode::Unauthorized);
    assert_code(f.db.register_module(&a, "intruso", &tracks_migrations()), ErrorCode::Unauthorized);
}

#[test]
fn una_sentencia_infinita_se_interrumpe() {
    let f = fixture_with(DbOptions { statement_timeout: Duration::from_millis(150), ..DbOptions::default() });
    let a = f.module("music");
    let started = std::time::Instant::now();
    assert_code(
        f.db.module_query(&a, "WITH RECURSIVE c(n) AS (SELECT 1 UNION ALL SELECT n + 1 FROM c) SELECT count(*) FROM c", &[]),
        ErrorCode::LimitExceeded,
    );
    assert!(started.elapsed() < Duration::from_secs(5));
    // la conexión sigue siendo utilizable tras la interrupción
    f.db.module_query(&a, "SELECT 1", &[]).unwrap();
}

#[test]
fn el_numero_de_filas_devueltas_esta_limitado() {
    let f = fixture_with(DbOptions { max_rows: 50, ..DbOptions::default() });
    let a = f.module("music");
    assert_code(
        f.db.module_query(&a, "WITH RECURSIVE c(n) AS (SELECT 1 UNION ALL SELECT n + 1 FROM c WHERE n < 500) SELECT n FROM c", &[]),
        ErrorCode::LimitExceeded,
    );
}

#[test]
fn las_claves_foraneas_se_aplican_dentro_del_modulo() {
    let f = fixture();
    let a = f
        .db
        .register_module(
            &f.core,
            "music",
            &[mig(
                1,
                "fk",
                "CREATE TABLE {{ns}}artists (id INTEGER PRIMARY KEY);
                 CREATE TABLE {{ns}}albums (id INTEGER PRIMARY KEY, artist INTEGER NOT NULL REFERENCES {{ns}}artists(id));",
            )],
        )
        .unwrap();
    assert!(f.db.module_execute(&a, "INSERT INTO {{ns}}albums (artist) VALUES (42)", &[]).is_err());
    f.db.module_execute(&a, "INSERT INTO {{ns}}artists (id) VALUES (1)", &[]).unwrap();
    f.db.module_execute(&a, "INSERT INTO {{ns}}albums (artist) VALUES (1)", &[]).unwrap();
}
