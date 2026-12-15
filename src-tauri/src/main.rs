#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod adapters;
mod db;

use tauri::Manager;

fn main() {
    tauri::Builder::default()
        .setup(|app| {
            let path = app.path().app_data_dir()?;
            std::fs::create_dir_all(&path)?;
            app.manage(db::Database::open(path.join("studio.sqlite3"))?);
            app.manage(adapters::Services::new()?);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            db::workspace,
            db::save_record,
            db::delete_record,
            adapters::save_connection,
            adapters::query_service,
            adapters::cancel_service
        ])
        .run(tauri::generate_context!())
        .expect("Studio OS failed to start");
}
