// Punto de entrada compartido por escritorio y móvil.
// La capa SQLite (rusqlite) y sus comandos se añadirán tras aprobar docs/adr/0003.
#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .run(tauri::generate_context!())
        .expect("error al ejecutar NEXUS");
}
