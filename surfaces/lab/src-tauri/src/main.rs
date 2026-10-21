//! Desktop shell for the lab: one window showing the same web build as the browser (`../proto/dist`).
//! No plugins, no IPC commands, no remote content; the page only reads its bundled assets.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    tauri::Builder::default().run(tauri::generate_context!()).expect("kanithanj lab shell failed to start");
}
