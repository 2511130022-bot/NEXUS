mod common;
use common::*;
use nexus_db::ErrorCode;
use serde_json::json;

#[test]
fn los_valores_hacen_viaje_de_ida_y_vuelta() {
    let f = fixture();
    let t = f.module("music");
    f.db.module_execute(
        &t,
        "INSERT INTO {{ns}}tracks (title, rating, data) VALUES (?, ?, ?)",
        &[json!("canción ñ 🎵"), json!(4.5), json!({"$blob": [0, 1, 255]})],
    )
    .unwrap();
    let r = f.db.module_query(&t, "SELECT title, rating, data, NULL AS nada, typeof(rating) AS tipo FROM {{ns}}tracks", &[]).unwrap();
    assert_eq!(r[0]["title"], json!("canción ñ 🎵"));
    assert_eq!(r[0]["rating"], json!(4.5));
    assert_eq!(r[0]["data"], json!({"$blob": [0, 1, 255]}));
    assert_eq!(r[0]["nada"], json!(null));
}

#[test]
fn los_enteros_de_64_bits_no_pierden_precision() {
    let f = fixture();
    let t = f.module("music");
    let big = "9223372036854775807"; // i64::MAX, no representable en un número JS
    f.db.module_execute(&t, "INSERT INTO {{ns}}tracks (id, title) VALUES (?, 'big')", &[json!({"$int": big})]).unwrap();
    let r = f.db.module_query(&t, "SELECT id FROM {{ns}}tracks WHERE title = 'big'", &[]).unwrap();
    assert_eq!(r[0]["id"], json!({"$int": big}));
    // un entero seguro vuelve como número normal
    f.db.module_execute(&t, "INSERT INTO {{ns}}tracks (id, title) VALUES (?, 'small')", &[json!(42)]).unwrap();
    let r = f.db.module_query(&t, "SELECT id FROM {{ns}}tracks WHERE title = 'small'", &[]).unwrap();
    assert_eq!(r[0]["id"], json!(42));
}

#[test]
fn rechaza_parametros_no_soportados() {
    let f = fixture();
    let t = f.module("music");
    for p in [
        json!(true),
        json!([1, 2]),
        json!({"otra": 1}),
        json!({"$int": "no-es-numero"}),
        json!({"$int": "99999999999999999999"}),
        json!({"$blob": [256]}),
        json!({"$blob": ["a"]}),
        json!(18446744073709551615u64),
    ] {
        assert_code(f.db.module_query(&t, "SELECT ?", &[p.clone()]), ErrorCode::InvalidArgument);
    }
}

#[test]
fn los_parametros_evitan_la_inyeccion_sql() {
    let f = fixture();
    let t = f.module("music");
    let evil = "x'); DROP TABLE m_music__tracks; --";
    f.db.module_execute(&t, "INSERT INTO {{ns}}tracks (title) VALUES (?)", &[json!(evil)]).unwrap();
    let r = f.db.module_query(&t, "SELECT title FROM {{ns}}tracks", &[]).unwrap();
    assert_eq!(r[0]["title"], json!(evil));
}

#[test]
fn errores_sql_normales_se_informan_como_sql() {
    let f = fixture();
    let t = f.module("music");
    assert_code(f.db.module_query(&t, "SELEC 1", &[]), ErrorCode::Sql);
    assert_code(f.db.module_query(&t, "SELECT * FROM m_music__no_existe", &[]), ErrorCode::Sql);
    assert_code(f.db.module_execute(&t, "INSERT INTO {{ns}}tracks (title) VALUES (NULL)", &[]), ErrorCode::Sql);
    assert_code(f.db.module_query(&t, "SELECT ?", &[]), ErrorCode::Sql);
}
