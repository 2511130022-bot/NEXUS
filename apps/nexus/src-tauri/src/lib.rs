// Punto de entrada compartido por escritorio y móvil.
mod db_commands;

use db_commands::SharedDb;
use nexus_db::NexusDb;
use std::sync::Arc;
use tauri::webview::PageLoadEvent;
use tauri::Manager;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .setup(|app| {
            let dir = app.path().app_data_dir()?;
            std::fs::create_dir_all(&dir)?;
            let db: SharedDb = Arc::new(NexusDb::open(&dir.join("nexus.sqlite"))?);
            app.manage(db);
            Ok(())
        })
        // Cada carga de página invalida todos los tokens. Solo el host puede hacerlo: así el Core
        // reclama una sesión nueva en cada arranque del frontend y ningún token sobrevive a una recarga.
        .on_page_load(|webview, payload| {
            if payload.event() == PageLoadEvent::Started {
                if let Some(db) = webview.try_state::<SharedDb>() {
                    db.reset_sessions();
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            db_commands::db_claim_core_session,
            db_commands::db_register_module,
            db_commands::db_module_execute,
            db_commands::db_module_query,
            db_commands::db_module_kv_get,
            db_commands::db_module_kv_set,
            db_commands::db_module_kv_delete,
            db_commands::db_module_kv_keys,
            db_commands::db_core_kv_get,
            db_commands::db_core_kv_set,
        ])
        .run(tauri::generate_context!())
        .expect("error al ejecutar NEXUS");
}
