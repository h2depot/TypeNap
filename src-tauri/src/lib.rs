#[cfg(any(windows, target_os = "linux", target_os = "macos"))]
mod browser;
#[cfg(windows)]
mod browser_page_zoom;
#[cfg(any(windows, target_os = "linux", target_os = "macos"))]
mod context_menu;
#[cfg(target_os = "macos")]
mod page_output;
pub mod file_ops;
pub mod soundeffect;
pub mod utils;
pub mod webbrowser;

use file_ops::{
    backup_manager, image_manager, document_manager, file_manager, initializer, json_editor,
    txt_editor, template_manager, duplicate_manager,
};
use tauri::Manager;
use utils::{battery_manager, time_manager};

#[cfg(windows)]
fn prepare_startup_background(app: &tauri::AppHandle) {
    use windows::{core::w, Win32::System::Registry::*};

    let theme = app.path().app_data_dir().ok()
        .and_then(|dir| std::fs::read(dir.join("settings.json")).ok())
        .and_then(|bytes| serde_json::from_slice::<serde_json::Value>(&bytes).ok());
    let shade = match theme.as_ref().and_then(|s| s["theme"].as_str()) {
        Some("Dark Theme") => 0x1a,
        Some("Light Theme") => 0xe5,
        _ => {
            let mut light = 1u32;
            let mut size = std::mem::size_of_val(&light) as u32;
            unsafe {
                let _ = RegGetValueW(
                    HKEY_CURRENT_USER,
                    w!("Software\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize"),
                    w!("AppsUseLightTheme"), RRF_RT_REG_DWORD, None,
                    Some(std::ptr::addr_of_mut!(light).cast()), Some(&mut size),
                );
            }
            if light == 0 { 0x1a } else { 0xe5 }
        }
    };
    wry::set_startup_background(shade, shade, shade);
}

#[cfg(windows)]
#[tauri::command]
fn dismiss_startup_background(window: tauri::Window) {
    if window.label() == "main" {
        if let Ok(hwnd) = window.hwnd() {
            wry::dismiss_startup_background(hwnd);
        }
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(
            tauri::plugin::Builder::<tauri::Wry>::new("https-navigation")
                .setup(|app, _| {
                    #[cfg(windows)]
                    prepare_startup_background(app);
                    Ok(())
                })
                .on_navigation(|webview, url| {
                    // Also enforce the policy for page links and redirects.
                    !webview.label().starts_with("search-") || url.scheme() == "https"
                })
                .on_page_load(|webview, payload| {
                    #[cfg(any(windows, target_os = "macos", target_os = "linux"))]
                    if payload.event() == tauri::webview::PageLoadEvent::Finished {
                        webbrowser::history::page_loaded(webview, payload.url());
                    }
                })
                .build(),
        )
        .plugin(
            tauri_plugin_window_state::Builder::new()
                // Keep decorations controlled by tauri.conf.json, even when an
                // older saved window state contains decorated: true.
                .with_state_flags(
                    tauri_plugin_window_state::StateFlags::all()
                        & !tauri_plugin_window_state::StateFlags::DECORATIONS,
                )
                .build(),
        )
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_os::init())
        .setup(|app| {
            app.manage(webbrowser::suggest_retriever::construct_http_client()?);
            #[cfg(any(windows, target_os = "macos", target_os = "linux"))]
            webbrowser::history::initialize(app.handle())?;
            #[cfg(any(windows, target_os = "macos", target_os = "linux"))]
            app.manage(webbrowser::cookies::CookieOperations::default());
            battery_manager::start_battery_monitor(app.handle().clone());
            Ok(())
        })
        .plugin(tauri_plugin_store::Builder::new().build())
        .plugin(tauri_plugin_opener::init())
        .invoke_handler(tauri::generate_handler![
            #[cfg(windows)] dismiss_startup_background,
            #[cfg(any(windows, target_os = "linux", target_os = "macos"))] browser::browser_layout,
            #[cfg(any(windows, target_os = "linux", target_os = "macos"))] webbrowser::downloads::browser_create_webview,
            #[cfg(any(windows, target_os = "linux", target_os = "macos"))] webbrowser::download_history::browser_download_history,
            #[cfg(any(windows, target_os = "linux", target_os = "macos"))] browser::browser_set_visible,
            #[cfg(target_os = "macos")] browser::browser_clear_layout,
            #[cfg(windows)] browser::browser_scene_layout,
            #[cfg(windows)] browser::browser_trackpad_zoom_install,
            #[cfg(windows)] browser_page_zoom::browser_page_zoom,
            #[cfg(any(windows, target_os = "linux", target_os = "macos"))] context_menu::browser_print,
            #[cfg(any(windows, target_os = "linux", target_os = "macos"))] context_menu::browser_context_menu_install,
            #[cfg(any(windows, target_os = "linux", target_os = "macos"))] context_menu::browser_context_menu_finish,
            #[cfg(any(windows, target_os = "linux", target_os = "macos"))] context_menu::browser_context_menu_uninstall,
            webbrowser::setup_url::setup_url,
            webbrowser::suggest_retriever::get_suggestions,
            webbrowser::setup_url::validate_shortcut_url,
            webbrowser::siteinfo_retriever::get_site_title,
            webbrowser::siteinfo_retriever::get_site_info,
            webbrowser::siteinfo_retriever::get_site_icon,
            webbrowser::webview_manager::webview_back,
            webbrowser::webview_manager::webview_forward,
            webbrowser::webview_manager::webview_reload,
            webbrowser::webview_manager::webview_navigate,
            webbrowser::webview_manager::webview_navigation_state,
            #[cfg(any(windows, target_os = "macos", target_os = "linux"))] webbrowser::history::browser_history_snapshot,
            #[cfg(any(windows, target_os = "macos", target_os = "linux"))] webbrowser::history::browser_history_delete,
            #[cfg(any(windows, target_os = "macos", target_os = "linux"))] webbrowser::history::browser_history_set_recording,
            #[cfg(any(windows, target_os = "macos", target_os = "linux"))] webbrowser::history::browser_history_revisit,
            #[cfg(any(windows, target_os = "macos", target_os = "linux"))] webbrowser::cookies::browser_cookies_snapshot,
            #[cfg(any(windows, target_os = "macos", target_os = "linux"))] webbrowser::cookies::browser_cookies_delete,
            initializer::initialize,
            initializer::create_dir_all,
            initializer::get_settings_state,
            initializer::get_toured_state,
            initializer::set_toured_state,
            file_manager::get_base_path,
            file_manager::get_story_list,
            file_manager::get_whole_txt_list,
            file_manager::get_story_info,
            file_manager::get_txt_content,
            file_manager::create_story,
            file_manager::delete_story,
            file_manager::rename_story,
            duplicate_manager::duplicate_story,
            duplicate_manager::duplicate_content,
            file_manager::delete_txt,
            file_manager::scan,
            file_manager::delete_non_txt_files,
            file_manager::update_story_synopsis,
            file_manager::update_story_cover,
            document_manager::create_document_txt,
            document_manager::save_document_content,
            document_manager::save_document_title,
            time_manager::get_current_timestamp,
            time_manager::get_current_date,
            txt_editor::load_txt,
            json_editor::create_document_json,
            json_editor::load_json,
            json_editor::save_json_content,
            json_editor::save_json_title,
            file_ops::flow_views::load_flow_views,
            file_ops::flow_views::save_flow_views,
            template_manager::list_templates,
            template_manager::save_template,
            template_manager::delete_template,
            template_manager::list_template_backups,
            template_manager::restore_template_backup,
            backup_manager::increment_backup,
            backup_manager::get_backup_history,
            backup_manager::get_deleted_files,
            backup_manager::restore_deleted_files,
            backup_manager::execute_complete_deletion,
            image_manager::add_user_image,
            image_manager::delete_user_image,
            image_manager::get_whole_image_list,
            image_manager::plan_user_image_rename,
            image_manager::rename_user_image,
            image_manager::get_image_renames,
            file_ops::asset_files::list_asset_files,
            file_ops::asset_files::read_asset_preview,
            file_ops::asset_files::import_asset_file,
            file_ops::asset_files::open_asset_file,
            file_ops::asset_files::rename_asset_file,
            file_ops::asset_files::delete_asset_file,
            soundeffect::commands::run_sound_effect,
            soundeffect::commands::run_enter_sound_effect,
            soundeffect::commands::load_wavfile
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
