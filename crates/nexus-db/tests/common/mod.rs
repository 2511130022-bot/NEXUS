#![allow(dead_code)]
use nexus_db::{DbError, DbOptions, ErrorCode, Migration, NexusDb};
use std::path::PathBuf;
use std::sync::atomic::{AtomicUsize, Ordering};

static COUNTER: AtomicUsize = AtomicUsize::new(0);

/// Directorio temporal único que se borra al terminar.
pub struct TempDir(pub PathBuf);

impl TempDir {
    pub fn new() -> Self {
        let n = COUNTER.fetch_add(1, Ordering::SeqCst);
        let dir = std::env::temp_dir().join(format!("nexus-db-test-{}-{n}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        Self(dir)
    }
    pub fn db_path(&self) -> PathBuf {
        self.0.join("nexus.sqlite")
    }
}

impl Drop for TempDir {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

pub fn mig(version: u32, name: &str, sql: &str) -> Migration {
    Migration { version, name: name.into(), sql: sql.into() }
}

pub fn tracks_migrations() -> Vec<Migration> {
    vec![mig(
        1,
        "tracks",
        "CREATE TABLE {{ns}}tracks (id INTEGER PRIMARY KEY, title TEXT NOT NULL, rating REAL, data BLOB);
         CREATE INDEX {{ns}}tracks_title ON {{ns}}tracks(title);",
    )]
}

pub struct Fixture {
    pub db: NexusDb,
    pub core: String,
}

pub fn fixture() -> Fixture {
    fixture_with(DbOptions::default())
}

pub fn fixture_with(options: DbOptions) -> Fixture {
    let db = NexusDb::open_in_memory_with(options).unwrap();
    let core = db.claim_core_session().unwrap();
    Fixture { db, core }
}

impl Fixture {
    /// Registra un módulo con la tabla `tracks` y devuelve su token.
    pub fn module(&self, id: &str) -> String {
        self.db.register_module(&self.core, id, &tracks_migrations()).unwrap()
    }
}

#[track_caller]
pub fn assert_code<T: std::fmt::Debug>(result: Result<T, DbError>, code: ErrorCode) -> DbError {
    match result {
        Ok(v) => panic!("se esperaba el error {code:?} pero fue Ok({v:?})"),
        Err(e) => {
            assert_eq!(e.code, code, "mensaje: {}", e.message);
            e
        }
    }
}
