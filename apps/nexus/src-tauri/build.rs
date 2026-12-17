/// Comandos de la aplicación expuestos al frontend. Al declararlos aquí, Tauri exige un permiso
/// explícito (`allow-<comando>`) en `capabilities/`: nada queda invocable por defecto.
const APP_COMMANDS: &[&str] = &[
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

fn main() {
    tauri_build::try_build(
        tauri_build::Attributes::new().app_manifest(tauri_build::AppManifest::new().commands(APP_COMMANDS)),
    )
    .expect("error al ejecutar tauri-build");
}
