// EMG Agent — coque Tauri (P17).
//
// Responsabilités de la coque (Rust) — le webview SPA reste pilote de la
// logique, la coque ne fait que les choses RLUI :
//   - spawn / kill du sidecar (`emg-agent daemon`, PyInstaller P14)
//   - fenêtre (cachée au démarrage, affichée après le spawn)
//   - barre système (icône, menu, IPC set_tray_state)
//   - IPC : get_sidecar_config, set_tray_state, show_window, quit_app
//   - hide-to-tray au clic sur la croix
//
// Le webview ne voit jamais l'URL loopback du sidecar : elle lui est injectée
// par get_sidecar_config(), lu depuis daemon.json + control-token dans la coque.

#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod sidecar;

use std::sync::{Arc, Mutex};

use tauri::menu::{Menu, MenuBuilder, MenuItem, SubmenuBuilder};
use tauri::tray::{MouseButton, MouseButtonState, TrayIcon, TrayIconBuilder, TrayIconEvent};
use tauri::{Emitter, Manager, WindowEvent};

use sidecar::SidecarConfig;

// ── Icônes barre système ────────────────────────────────────────────────────

fn tray_icon(bytes: &'static [u8]) -> tauri::image::Image<'static> {
    tauri::image::Image::from_bytes(bytes).expect("icône barre système illisible")
}

fn load_tray_icon(state: &str) -> tauri::image::Image<'static> {
    let bytes: &'static [u8] = match state {
        "ok" => include_bytes!("../icons/tray-ok.png").as_slice(),
        "warning" => include_bytes!("../icons/tray-warning.png").as_slice(),
        "error" => include_bytes!("../icons/tray-error.png").as_slice(),
        _ => include_bytes!("../icons/tray-offline.png").as_slice(),
    };
    tray_icon(bytes)
}

// ── État partagé ────────────────────────────────────────────────────────────

/// État du tray — lu/écrit par le IPC set_tray_state.
struct TrayShared {
    icon: TrayIcon,
    status_item: MenuItem<tauri::Wry>,
    toggle_item: MenuItem<tauri::Wry>,
    session_active: Mutex<bool>,
}

// ── IPC ─────────────────────────────────────────────────────────────────────

/// Lit daemon.json + control-token (avec polling court) et retourne
/// { base_url, token }. Rejet si le sidecar ne démarre pas.
#[tauri::command]
fn get_sidecar_config() -> Result<SidecarConfig, String> {
    sidecar::wait_config(sidecar::CONFIG_TIMEOUT)
        .ok_or_else(|| "le sidecar n'a pas démarré (daemon.json absent ou invalide)".to_string())
}

/// Affiche et focce la fenêtre principale.
#[tauri::command]
fn show_window(app: tauri::AppHandle) -> Result<(), String> {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        window.show().map_err(|e| e.to_string())?;
        let _ = window.set_focus();
    }
    Ok(())
}

/// Arrête le sidecar proprement puis quitte l'application.
#[tauri::command]
fn quit_app(app: tauri::AppHandle) -> Result<(), String> {
    sidecar::kill(&app);
    app.exit(0);
    Ok(())
}

/// Met à jour l'icône, le libellé de la ligne d'état et le bouton « séance ».
#[tauri::command]
fn set_tray_state(
    state: String,
    label: String,
    session_active: bool,
    shared: tauri::State<'_, Arc<TrayShared>>,
) -> Result<(), String> {
    let icon = load_tray_icon(&state);
    shared.icon.set_icon(Some(icon)).map_err(|e| e.to_string())?;

    let label = label.trim();
    let label = if label.is_empty() { "EMG Agent" } else { label };
    shared.status_item.set_text(label).map_err(|e| e.to_string())?;

    let text = if session_active { "Arrêter la séance" } else { "Démarrer une séance" };
    shared.toggle_item.set_text(text).map_err(|e| e.to_string())?;

    *shared.session_active.lock().unwrap() = session_active;
    Ok(())
}

// ── Tray ────────────────────────────────────────────────────────────────────

fn build_tray(app: &tauri::App) -> Result<(TrayIcon, MenuItem<tauri::Wry>, MenuItem<tauri::Wry>), Box<dyn std::error::Error>> {
    let status_item = MenuItem::with_id(app, "tray:status", "EMG Agent", false, None::<&str>)?;
    let open_item = MenuItem::with_id(app, "tray:open", "Ouvrir l'interface", true, None::<&str>)?;
    let toggle_item = MenuItem::with_id(app, "tray:toggle-session", "Démarrer une séance", true, None::<&str>)?;
    let quit_item = MenuItem::with_id(app, "tray:quit", "Quitter EMG Agent", true, None::<&str>)?;

    let menu = MenuBuilder::new(app)
        .item(&status_item)
        .separator()
        .item(&open_item)
        .item(&toggle_item)
        .separator()
        .item(&quit_item)
        .build()?;

    let tray = TrayIconBuilder::with_id("main-tray")
        .icon(load_tray_icon("offline"))
        .tooltip("EMG Agent")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                let app = tray.app_handle();
                if let Some(window) = app.get_webview_window("main") {
                    if window.is_visible().unwrap_or(false) {
                        let _ = window.hide();
                    } else {
                        let _ = window.unminimize();
                        let _ = window.show();
                        let _ = window.set_focus();
                    }
                }
            }
        })
        .build(app)?;

    Ok((tray, status_item, toggle_item))
}

/// Système de menu de l'application (menubar macOS) avec Quitter (CmdOrCtrl+Q).
fn build_app_menu(app: &tauri::App) -> Result<Menu<tauri::Wry>, Box<dyn std::error::Error>> {
    let quit_item = MenuItem::with_id(
        app,
        "app:quit",
        "Quitter EMG Agent",
        true,
        Some("CmdOrCtrl+Q"),
    )?;
    let app_submenu = SubmenuBuilder::new(app, "EMG Agent")
        .item(&quit_item)
        .build()?;
    let menu = MenuBuilder::new(app).item(&app_submenu).build()?;
    Ok(menu)
}

// ── Main ────────────────────────────────────────────────────────────────────

fn main() {
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_shell::init())
        .plugin(tauri_plugin_http::init())
        .plugin(tauri_plugin_websocket::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .invoke_handler(tauri::generate_handler![
            get_sidecar_config,
            show_window,
            quit_app,
            set_tray_state
        ])
        .setup(|app| {
            // 0) État du sidecar (tenu pour être tué proprement à la sortie).
            app.manage(sidecar::SidecarState::default());

            // 1) Spawn du sidecar — le daemon écrit daemon.json/control-token
            //    après avoir trouvé un port libre.
            // Démarrer le daemon (asynchrone — les erreurs sont loggées dans
            // la console et la page affiche une bannière « démarrage… » tant
            // que le sidecar ne répond pas, P17).
            let handle = app.handle().clone();
            sidecar::spawn(&handle);

            // 2) Tray.
            let (icon, status_item, toggle_item) = build_tray(app).map_err(|e| {
                eprintln!("[tray] build échoué: {e}");
                e
            })?;
            app.manage(Arc::new(TrayShared {
                icon,
                status_item,
                toggle_item,
                session_active: Mutex::new(false),
            }));

            // 3) Menubar macOS (Quitter / Cmd+Q).
            if let Ok(menu) = build_app_menu(app) {
                if let Err(e) = app.set_menu(menu) {
                    eprintln!("[menu] échec du menu de l'app: {e}");
                }
            }

            // 4) Afficher la fenêtre (cachée au chargement — visible:false).
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.show();
            }

            // 5) Événement de menu global (tray + menu de l'app).
            app.on_menu_event(move |app, event| {
                let id = event.id().0.as_str().to_string();
                match id.as_str() {
                    "tray:open" | "app:open" => {
                        if let Some(window) = app.get_webview_window("main") {
                            let _ = window.unminimize();
                            let _ = window.show();
                            let _ = window.set_focus();
                        }
                        let _ = app.emit("tray:open-window", ());
                    }
                    "tray:toggle-session" => {
                        let active = *app.state::<Arc<TrayShared>>().session_active.lock().unwrap();
                        let _ = app.emit("tray:toggle-session", serde_json::json!({ "active": active }));
                    }
                    "tray:quit" | "app:quit" => {
                        sidecar::kill(app);
                        app.exit(0);
                    }
                    _ => {}
                }
            });

            Ok(())
        })
        .on_window_event(|window, event| {
            // Hiding to tray: la croix ne ferme pas l'application — on cache.
            if let WindowEvent::CloseRequested { api, .. } = event {
                if window.label() == "main" {
                    let _ = window.hide();
                    api.prevent_close();
                }
            }
        })
        .build(tauri::generate_context!())
        .expect("erreur lors de la construction de l'application Tauri");

    app.run(|app_handle, event| {
        // Sécurité : si l'app se termine sans passe par Quitter, on tue qd mm.
        if let tauri::RunEvent::ExitRequested { .. } = event {
            sidecar::kill(app_handle);
        }
    });
}
