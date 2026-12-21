#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod adapters;
mod db;
mod proposals;
mod worktools;

use tauri::Manager;

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(
            tauri_plugin_opener::Builder::new()
                .open_js_links_on_click(false)
                .build(),
        )
        .setup(|app| {
            let path = app.path().app_data_dir()?;
            std::fs::create_dir_all(&path)?;
            app.manage(db::Database::open(path.join("studio.sqlite3"))?);
            app.manage(adapters::Services::new()?);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            worktools::workspace_cache,
            worktools::receive_goods,
            adapters::recognition::assistant::chat,
            db::workspace,
            db::save_record,
            db::delete_record,
            adapters::save_connection,
            adapters::recognition::providers::model_profiles,
            adapters::recognition::providers::probe_model,
            adapters::recognition::recognize,
            adapters::query_service,
            adapters::cancel_service,
            proposals::proposal_list,
            proposals::proposal_read,
            proposals::proposal_snapshot,
            proposals::proposal_mutate,
            proposals::proposal_export_context,
            proposals::proposal_save_export
        ])
        .run(tauri::generate_context!())
        .expect("Studio OS failed to start");
}
