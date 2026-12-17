//! Arnés de pruebas: expone `ipc::dispatch` por stdin/stdout (una línea JSON por petición).
//! Petición: {"id":1,"cmd":"db_module_query","args":{...}}  |  {"id":2,"cmd":"__reset"} (simula una
//! recarga de página del host). Respuesta: {"id":1,"ok":<valor>} | {"id":1,"err":{"code","message"}}.
//! Solo para pruebas; no forma parte de la aplicación.
use nexus_db::{ipc, NexusDb};
use serde_json::{json, Value};
use std::io::{BufRead, Write};

fn main() {
    let db = NexusDb::open_in_memory().expect("no se pudo abrir la base de datos en memoria");
    let stdin = std::io::stdin();
    let mut out = std::io::stdout().lock();
    for line in stdin.lock().lines() {
        let Ok(line) = line else { break };
        if line.trim().is_empty() {
            continue;
        }
        let req: Value = serde_json::from_str(&line).expect("petición no válida");
        let id = req["id"].clone();
        let cmd = req["cmd"].as_str().unwrap_or("");
        let reply = if cmd == "__reset" {
            db.reset_sessions();
            json!({ "id": id, "ok": null })
        } else {
            match ipc::dispatch(&db, cmd, &req["args"]) {
                Ok(v) => json!({ "id": id, "ok": v }),
                Err(e) => json!({ "id": id, "err": e }),
            }
        };
        writeln!(out, "{reply}").unwrap();
        out.flush().unwrap();
    }
}
