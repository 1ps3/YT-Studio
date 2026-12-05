mod apple_music;
mod engine;
mod queue;
mod spotify;
mod updater;
mod window_frame;
mod ytdlp;

use engine::{
    check_engine_status, install_engine_components, resolve_all_paths, EngineOverrides,
    EngineStatus,
};
use queue::{EnqueueRequest, HistoryEntry, QueueManager, QueueSnapshot};
use serde::{de::DeserializeOwned, Deserialize, Serialize};
use std::io::Write;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Arc;
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, LogicalSize, Manager, Size, State};
use tauri_plugin_clipboard_manager::ClipboardExt;
use tauri_plugin_dialog::DialogExt;
use tokio::sync::Mutex;
use window_frame::{
    apply_window_bounds, apply_window_mode_resize, emit_window_state_if_changed,
    ensure_tray_menu_window, hide_main_window_to_tray, now_epoch_ms, position_and_show_tray_menu,
    query_window_state, set_window_rect_atomic, show_main_window, snapshot_window_bounds,
    validate_window_position, SavedWindowLayout, WindowFrameState, APP_EXITING, COMPACT_ASPECT,
    COMPACT_DEFAULT_W, COMPACT_MAX_W, COMPACT_MIN_W, CURRENT_WINDOW_IS_FULL, FULL_MIN_H,
    FULL_MIN_W, LAST_TRAY_BLUR_MS, UI_SURFACE_ACTIVE, WINDOW_LAYOUT_READY,
};
use ytdlp::{inspect_url, CookiesSource, DownloadOptions, InspectedMedia};

#[cfg(target_os = "windows")]
use engine::CREATE_NO_WINDOW;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct PersistedConfig {
    pub default_options: DownloadOptions,
    pub engine_overrides: EngineOverrides,
    pub max_concurrent: usize,
    pub ui_prefs: serde_json::Value,
    pub window_layout: SavedWindowLayout,
}

impl Default for PersistedConfig {
    fn default() -> Self {
        Self {
            default_options: DownloadOptions::default(),
            engine_overrides: EngineOverrides::default(),
            max_concurrent: 2,
            ui_prefs: serde_json::json!({}),
            window_layout: SavedWindowLayout::default(),
        }
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct TrayMenuState {
    theme: String,
    engine_ready: bool,
    active_count: usize,
    queued_count: usize,
    is_visible: bool,
    is_compact: bool,
    output_dir: String,
}

struct AppState {
    config: Arc<Mutex<PersistedConfig>>,
    config_path: Option<PathBuf>,
    managed_bin_dir: PathBuf,
    queue: QueueManager,
    engine_ready_cached: AtomicBool,
}

static LAYOUT_SAVE_GEN: AtomicU64 = AtomicU64::new(0);
static CONFIG_SAVE_GEN: AtomicU64 = AtomicU64::new(0);

fn cancel_pending_layout_save() {
    LAYOUT_SAVE_GEN.fetch_add(1, Ordering::Relaxed);
}

pub(crate) fn load_json_with_backup<T: DeserializeOwned + Default>(path: &Option<PathBuf>) -> T {
    let Some(p) = path else {
        return T::default();
    };
    if let Ok(raw) = std::fs::read_to_string(p) {
        if let Ok(parsed) = serde_json::from_str::<T>(&raw) {
            return parsed;
        }
    }
    let bak = p.with_extension("json.bak");
    if let Ok(raw) = std::fs::read_to_string(&bak) {
        if let Ok(parsed) = serde_json::from_str::<T>(&raw) {
            return parsed;
        }
    }
    T::default()
}

pub(crate) fn save_json_atomic<T: Serialize + ?Sized>(path: &Option<PathBuf>, data: &T) {
    let Some(p) = path else { return };
    if let Some(parent) = p.parent() {
        let _ = std::fs::create_dir_all(parent);
    }
    let Ok(json) = serde_json::to_string_pretty(data) else {
        return;
    };
    // Power-loss-safe atomic write: .tmp -> sync_all() -> .bak backup -> retry rename
    let tmp = p.with_extension("json.tmp");
    let bak = p.with_extension("json.bak");
    let wrote = (|| -> std::io::Result<()> {
        let mut f = std::fs::File::create(&tmp)?;
        f.write_all(json.as_bytes())?;
        f.sync_all()?;
        Ok(())
    })();
    if wrote.is_err() {
        let _ = std::fs::remove_file(&tmp);
        return;
    }
    if p.exists() {
        let _ = std::fs::copy(p, &bak);
    }
    for attempt in 0..5u64 {
        if std::fs::rename(&tmp, p).is_ok() {
            return;
        }
        std::thread::sleep(std::time::Duration::from_millis(15 * (attempt + 1)));
    }
    let _ = std::fs::remove_file(&tmp);
}

fn load_config(path: &Option<PathBuf>) -> PersistedConfig {
    load_json_with_backup(path)
}

fn save_config_disk(path: &Option<PathBuf>, cfg: &PersistedConfig) {
    CONFIG_SAVE_GEN.fetch_add(1, Ordering::Relaxed);
    save_json_atomic(path, cfg);
}

fn schedule_window_layout_save(window: tauri::WebviewWindow) {
    if !WINDOW_LAYOUT_READY.load(Ordering::Relaxed) {
        return;
    }
    let save_gen = LAYOUT_SAVE_GEN.fetch_add(1, Ordering::Relaxed).wrapping_add(1);
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(std::time::Duration::from_millis(350)).await;
        if LAYOUT_SAVE_GEN.load(Ordering::Relaxed) != save_gen {
            return;
        }
        // Snapshot window bounds OFF-LOCK first so we never hold `config` across OS window getters
        let Some(snap) = snapshot_window_bounds(&window) else {
            return;
        };
        let state = window.state::<AppState>();
        let mut cfg = state.config.lock().await;
        apply_window_bounds(&snap, &mut cfg.window_layout);
        save_config_disk(&state.config_path, &cfg);
    });
}

#[cfg(target_os = "macos")]
fn macos_tray_template_icon() -> tauri::image::Image<'static> {
    // 44x44 (@2x Retina = 22pt) 4x4 supersampled alpha-only monochrome silhouette
    // matching YT Studio's downward capture arrow + dock bar icon.
    const SIZE: usize = 44;
    let cx = 22.0_f32;
    let cy = 22.0_f32;

    fn dist_seg(px: f32, py: f32, ax: f32, ay: f32, bx: f32, by: f32) -> f32 {
        let pax = px - ax;
        let pay = py - ay;
        let bax = bx - ax;
        let bay = by - ay;
        let h = ((pax * bax + pay * bay) / (bax * bax + bay * bay)).clamp(0.0, 1.0);
        (pax - bax * h).hypot(pay - bay * h)
    }

    let mut rgba = vec![0u8; SIZE * SIZE * 4];
    for y in 0..SIZE {
        for x in 0..SIZE {
            let mut alpha_sum = 0.0_f32;
            for sy in 0..4 {
                let dy = (y as f32 + (sy as f32 + 0.5) * 0.25) - cy;
                for sx in 0..4 {
                    let dx = (x as f32 + (sx as f32 + 0.5) * 0.25) - cx;

                    let on_stem = dist_seg(dx, dy, 0.0, -13.0, 0.0, 3.8) <= 2.35;
                    let on_left = dist_seg(dx, dy, -8.8, -3.4, 0.0, 5.2) <= 2.35;
                    let on_right = dist_seg(dx, dy, 8.8, -3.4, 0.0, 5.2) <= 2.35;
                    let on_bar = dist_seg(dx, dy, -10.4, 12.6, 10.4, 12.6) <= 2.1;

                    if on_stem || on_left || on_right {
                        alpha_sum += 1.0;
                    } else if on_bar {
                        alpha_sum += 0.78;
                    }
                }
            }
            if alpha_sum > 0.0 {
                let alpha = ((alpha_sum / 16.0) * 255.0).round().clamp(0.0, 255.0) as u8;
                let idx = (y * SIZE + x) * 4;
                rgba[idx + 3] = alpha;
            }
        }
    }
    tauri::image::Image::new_owned(rgba, SIZE as u32, SIZE as u32)
}

fn close_action_pref_key() -> &'static str {
    #[cfg(target_os = "macos")]
    {
        "closeActionMac"
    }
    #[cfg(not(target_os = "macos"))]
    {
        "closeActionWin"
    }
}

fn open_path_in_os(path: &str, reveal: bool) -> Result<(), String> {
    let trimmed = path.trim();
    if trimmed.is_empty() {
        return Err("Empty path.".to_string());
    }
    let p = PathBuf::from(trimmed);
    if !p.exists() {
        return Err(format!("Path does not exist: {trimmed}"));
    }

    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        if reveal && p.is_file() {
            std::process::Command::new("explorer")
                .args(["/select,", trimmed])
                .creation_flags(CREATE_NO_WINDOW)
                .spawn()
                .map_err(|e| format!("Failed opening Explorer: {e}"))?;
        } else {
            updater::win32_shell_open(trimmed)?;
        }
    }

    #[cfg(target_os = "macos")]
    {
        let mut cmd = std::process::Command::new("open");
        if reveal && p.is_file() {
            cmd.arg("-R");
        }
        cmd.arg(trimmed)
            .spawn()
            .map_err(|e| format!("Failed opening path: {e}"))?;
    }

    #[cfg(all(not(target_os = "windows"), not(target_os = "macos")))]
    {
        let target = if reveal && p.is_file() {
            p.parent()
                .map(|d| d.to_string_lossy().to_string())
                .unwrap_or_else(|| trimmed.to_string())
        } else {
            trimmed.to_string()
        };
        std::process::Command::new("xdg-open")
            .arg(target)
            .spawn()
            .map_err(|e| format!("Failed opening path: {e}"))?;
    }

    Ok(())
}

fn build_tray_menu_state_nonblocking(app: &AppHandle) -> Option<TrayMenuState> {
    let state = app.state::<AppState>();
    let default_theme = if cfg!(target_os = "macos") {
        "liquidglass"
    } else {
        "obsidian"
    };
    let (theme, output_dir) = match state.config.try_lock() {
        Ok(cfg) => {
            let t = cfg
                .ui_prefs
                .get("theme")
                .and_then(|v| v.as_str())
                .unwrap_or(default_theme)
                .to_string();
            (t, cfg.default_options.output_dir.clone())
        }
        Err(_) => return None,
    };
    let (active_count, queued_count) = state.queue.try_counts()?;
    let engine_ready = state.engine_ready_cached.load(Ordering::Relaxed);
    let is_visible = app
        .get_webview_window("main")
        .and_then(|w| w.is_visible().ok())
        .unwrap_or(false);

    Some(TrayMenuState {
        theme,
        engine_ready,
        active_count,
        queued_count,
        is_visible,
        is_compact: !CURRENT_WINDOW_IS_FULL.load(Ordering::Relaxed),
        output_dir,
    })
}

async fn build_tray_menu_state_async(app: &AppHandle) -> TrayMenuState {
    let state = app.state::<AppState>();
    let default_theme = if cfg!(target_os = "macos") {
        "liquidglass"
    } else {
        "obsidian"
    };
    let (theme, output_dir, overrides) = {
        let cfg = state.config.lock().await;
        let t = cfg
            .ui_prefs
            .get("theme")
            .and_then(|v| v.as_str())
            .unwrap_or(default_theme)
            .to_string();
        (t, cfg.default_options.output_dir.clone(), cfg.engine_overrides.clone())
    };
    let custom_dir = overrides
        .custom_bin_dir
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(PathBuf::from);
    let engine_ready = resolve_all_paths(custom_dir.as_deref(), &state.managed_bin_dir).is_ok();
    state.engine_ready_cached.store(engine_ready, Ordering::Relaxed);
    let q = state.queue.snapshot().await;
    let is_visible = app
        .get_webview_window("main")
        .and_then(|w| w.is_visible().ok())
        .unwrap_or(false);

    TrayMenuState {
        theme,
        engine_ready,
        active_count: q.active_count,
        queued_count: q.queued_count,
        is_visible,
        is_compact: !CURRENT_WINDOW_IS_FULL.load(Ordering::Relaxed),
        output_dir,
    }
}

fn extract_urls_from_text(text: &str) -> Vec<String> {
    let mut urls = Vec::new();
    let normalized = text
        .replace("https://", "\nhttps://")
        .replace("http://", "\nhttp://")
        .replace("spotify:", "\nspotify:");
    for token in normalized.split(|c: char| c.is_whitespace() || matches!(c, ',' | ';')) {
        let cleaned = token
            .trim_matches(|c: char| matches!(c, '"' | '\'' | '<' | '>' | '(' | ')' | '[' | ']'))
            .trim_end_matches(|c: char| matches!(c, '.' | ',' | ';' | '!' | '?'));
        let is_valid = (cleaned.starts_with("http://") || cleaned.starts_with("https://"))
            && cleaned.len() > 10
            || spotify::is_spotify_url(cleaned);
        if is_valid && !urls.iter().any(|u| u == cleaned) {
            urls.push(cleaned.to_string());
        }
    }
    urls
}

async fn expand_collection_items(items: Vec<EnqueueRequest>) -> Result<Vec<EnqueueRequest>, String> {
    let mut expanded = Vec::with_capacity(items.len());
    for item in items {
        if let Some((kind, _)) = spotify::parse_spotify_url(&item.url) {
            if kind == "album" || kind == "playlist" {
                let media = spotify::inspect_spotify_url(&item.url).await?;
                for entry in media.entries {
                    let mut opts = item.options.clone();
                    opts.style = ytdlp::DownloadStyle::AudioOnly;
                    opts.trim_enabled = false;
                    expanded.push(EnqueueRequest {
                        url: entry.url,
                        title: Some(entry.title),
                        uploader: entry.uploader.or_else(|| Some(media.uploader.clone())),
                        thumbnail: entry.thumbnail.or_else(|| media.thumbnail.clone()),
                        duration: entry.duration,
                        options: opts,
                    });
                }
                continue;
            }
        }
        if let Some((kind, _, _)) = apple_music::parse_apple_music_url(&item.url) {
            if kind == "album" {
                let media = apple_music::inspect_apple_music_url(&item.url).await?;
                for entry in media.entries {
                    let mut opts = item.options.clone();
                    opts.style = ytdlp::DownloadStyle::AudioOnly;
                    opts.trim_enabled = false;
                    expanded.push(EnqueueRequest {
                        url: entry.url,
                        title: Some(entry.title),
                        uploader: entry.uploader.or_else(|| Some(media.uploader.clone())),
                        thumbnail: entry.thumbnail.or_else(|| media.thumbnail.clone()),
                        duration: entry.duration,
                        options: opts,
                    });
                }
                continue;
            }
        }
        expanded.push(item);
    }
    Ok(expanded)
}

// =========================
// TAURI COMMANDS
// =========================

#[tauri::command]
async fn get_engine_status(state: State<'_, AppState>) -> Result<EngineStatus, String> {
    let overrides = state.config.lock().await.engine_overrides.clone();
    let status = check_engine_status(&overrides, &state.managed_bin_dir).await;
    state.engine_ready_cached.store(status.ready, Ordering::Relaxed);
    Ok(status)
}

#[tauri::command]
async fn install_engine(
    components: Vec<String>,
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<EngineStatus, String> {
    let overrides = state.config.lock().await.engine_overrides.clone();
    let status = install_engine_components(&app, &state.managed_bin_dir, &components, &overrides).await?;
    state.engine_ready_cached.store(status.ready, Ordering::Relaxed);
    let _ = app.emit("engine-status-changed", &status);
    Ok(status)
}

#[tauri::command]
async fn inspect_media(
    url: String,
    cookies_source: CookiesSource,
    state: State<'_, AppState>,
) -> Result<InspectedMedia, String> {
    if spotify::is_spotify_url(&url) {
        return spotify::inspect_spotify_url(&url).await;
    }
    if apple_music::is_apple_music_url(&url) {
        return apple_music::inspect_apple_music_url(&url).await;
    }
    let overrides = state.config.lock().await.engine_overrides.clone();
    let custom_dir = overrides
        .custom_bin_dir
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(PathBuf::from);
    let paths = resolve_all_paths(custom_dir.as_deref(), &state.managed_bin_dir)?;
    inspect_url(&url, &cookies_source, &paths).await
}

#[tauri::command]
async fn enqueue_downloads(
    items: Vec<EnqueueRequest>,
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<QueueSnapshot, String> {
    let expanded = expand_collection_items(items).await?;
    Ok(state.queue.enqueue(&app, expanded).await)
}

#[tauri::command]
async fn get_queue_state(state: State<'_, AppState>) -> Result<QueueSnapshot, String> {
    Ok(state.queue.snapshot().await)
}

#[tauri::command]
async fn pause_job(id: String, app: AppHandle, state: State<'_, AppState>) -> Result<QueueSnapshot, String> {
    Ok(state.queue.pause_job(&app, &id).await)
}

#[tauri::command]
async fn pause_all_jobs(app: AppHandle, state: State<'_, AppState>) -> Result<QueueSnapshot, String> {
    Ok(state.queue.pause_all(&app).await)
}

#[tauri::command]
async fn resume_job(id: String, app: AppHandle, state: State<'_, AppState>) -> Result<QueueSnapshot, String> {
    Ok(state.queue.resume_job(&app, &id).await)
}

#[tauri::command]
async fn resume_all_jobs(app: AppHandle, state: State<'_, AppState>) -> Result<QueueSnapshot, String> {
    Ok(state.queue.resume_all(&app).await)
}

#[tauri::command]
async fn retry_all_failed_jobs(app: AppHandle, state: State<'_, AppState>) -> Result<QueueSnapshot, String> {
    Ok(state.queue.retry_all_failed(&app).await)
}

#[tauri::command]
async fn cancel_job(id: String, app: AppHandle, state: State<'_, AppState>) -> Result<QueueSnapshot, String> {
    Ok(state.queue.cancel_job(&app, &id).await)
}

#[tauri::command]
async fn remove_job(id: String, app: AppHandle, state: State<'_, AppState>) -> Result<QueueSnapshot, String> {
    Ok(state.queue.remove_job(&app, &id).await)
}

#[tauri::command]
async fn clear_finished_jobs(app: AppHandle, state: State<'_, AppState>) -> Result<QueueSnapshot, String> {
    Ok(state.queue.clear_finished(&app).await)
}

#[tauri::command]
async fn set_max_concurrent(
    max_concurrent: usize,
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<QueueSnapshot, String> {
    {
        let mut cfg = state.config.lock().await;
        cfg.max_concurrent = max_concurrent.clamp(1, 4);
        save_config_disk(&state.config_path, &cfg);
    }
    Ok(state.queue.set_max_concurrent(&app, max_concurrent).await)
}

#[tauri::command]
async fn get_history(state: State<'_, AppState>) -> Result<Vec<HistoryEntry>, String> {
    Ok(state.queue.history().await)
}

#[tauri::command]
async fn clear_history(app: AppHandle, state: State<'_, AppState>) -> Result<(), String> {
    state.queue.clear_history(&app).await;
    Ok(())
}

#[tauri::command]
async fn remove_history_item(
    id: String,
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<Vec<HistoryEntry>, String> {
    Ok(state.queue.remove_history_item(&app, &id).await)
}

#[tauri::command]
async fn get_config(state: State<'_, AppState>) -> Result<PersistedConfig, String> {
    Ok(state.config.lock().await.clone())
}

#[tauri::command]
async fn save_default_options(
    options: DownloadOptions,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let mut cfg = state.config.lock().await;
    cfg.default_options = options;
    save_config_disk(&state.config_path, &cfg);
    Ok(())
}

#[tauri::command]
async fn save_engine_overrides(
    overrides: EngineOverrides,
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<EngineStatus, String> {
    {
        let mut cfg = state.config.lock().await;
        cfg.engine_overrides = overrides.clone();
        save_config_disk(&state.config_path, &cfg);
    }
    state.queue.update_engine_overrides(overrides.clone()).await;
    let status = check_engine_status(&overrides, &state.managed_bin_dir).await;
    state.engine_ready_cached.store(status.ready, Ordering::Relaxed);
    let _ = app.emit("engine-status-changed", &status);
    Ok(status)
}

#[tauri::command]
async fn save_ui_prefs(
    prefs: serde_json::Value,
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let theme_opt = prefs.get("theme").and_then(|v| v.as_str()).map(str::to_string);
    {
        let mut cfg = state.config.lock().await;
        cfg.ui_prefs = prefs;
        save_config_disk(&state.config_path, &cfg);
    }
    if let Some(theme) = theme_opt {
        if let Some(tw) = app.get_webview_window("tray-menu") {
            let _ = tw.emit("theme-changed", theme);
        }
    }
    Ok(())
}

#[tauri::command]
async fn pick_output_folder(
    initial_dir: Option<String>,
    app: AppHandle,
) -> Result<Option<String>, String> {
    let (tx, rx) = tokio::sync::oneshot::channel();
    let mut builder = app.dialog().file().set_title("Choose Download Folder");
    if let Some(dir) = initial_dir.as_deref().filter(|s| !s.trim().is_empty()) {
        let p = PathBuf::from(dir);
        if p.is_dir() {
            builder = builder.set_directory(p);
        }
    }
    builder.pick_folder(move |folder| {
        let _ = tx.send(folder.and_then(|fp| fp.into_path().ok()).map(|p| p.to_string_lossy().to_string()));
    });
    rx.await.map_err(|_| "Folder picker canceled".to_string())
}

#[tauri::command]
async fn pick_cookies_file(app: AppHandle) -> Result<Option<String>, String> {
    let (tx, rx) = tokio::sync::oneshot::channel();
    app.dialog()
        .file()
        .set_title("Select Netscape cookies.txt")
        .add_filter("Cookies File", &["txt"])
        .pick_file(move |file| {
            let _ = tx.send(file.and_then(|fp| fp.into_path().ok()).map(|p| p.to_string_lossy().to_string()));
        });
    rx.await.map_err(|_| "File picker canceled".to_string())
}

#[tauri::command]
async fn open_file(path: String) -> Result<(), String> {
    open_path_in_os(&path, false)
}

#[tauri::command]
async fn reveal_in_folder(path: String) -> Result<(), String> {
    open_path_in_os(&path, true)
}

#[tauri::command]
async fn open_output_folder(path: Option<String>, state: State<'_, AppState>) -> Result<(), String> {
    let target = match path.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        Some(p) => p.to_string(),
        None => state.config.lock().await.default_options.output_dir.clone(),
    };
    let _ = std::fs::create_dir_all(&target);
    open_path_in_os(&target, false)
}

#[tauri::command]
async fn read_clipboard_text(app: AppHandle) -> Result<String, String> {
    app.clipboard()
        .read_text()
        .map_err(|e| format!("Clipboard read failed: {e}"))
}

#[tauri::command]
async fn paste_and_quick_download(
    options: Option<DownloadOptions>,
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<usize, String> {
    let text = app
        .clipboard()
        .read_text()
        .map_err(|e| format!("Could not read clipboard: {e}"))?;
    let urls = extract_urls_from_text(&text);
    if urls.is_empty() {
        return Err("No valid URL found in clipboard.".to_string());
    }
    let opts = match options {
        Some(o) => o,
        None => state.config.lock().await.default_options.clone(),
    };
    let reqs: Vec<EnqueueRequest> = urls
        .into_iter()
        .map(|url| EnqueueRequest {
            url,
            title: None,
            uploader: None,
            thumbnail: None,
            duration: None,
            options: opts.clone(),
        })
        .collect();
    let expanded = expand_collection_items(reqs).await?;
    let count = expanded.len();
    let _ = state.queue.enqueue(&app, expanded).await;
    Ok(count)
}

#[tauri::command]
async fn set_window_size(
    width: f64,
    height: f64,
    min_width: f64,
    min_height: f64,
    anchor_right: bool,
    resizable: bool,
    is_full: bool,
    window: tauri::WebviewWindow,
    state: State<'_, AppState>,
) -> Result<(), String> {
    cancel_pending_layout_save();
    apply_window_mode_resize(
        &window,
        width,
        height,
        min_width,
        min_height,
        anchor_right,
        resizable,
        is_full,
    )?;
    let snap = snapshot_window_bounds(&window);
    {
        let mut cfg = state.config.lock().await;
        if let Some(ref s) = snap {
            apply_window_bounds(s, &mut cfg.window_layout);
        }
        cfg.window_layout.mode = Some(if is_full { "full" } else { "compact" }.to_string());
        save_config_disk(&state.config_path, &cfg);
    }
    Ok(())
}

#[tauri::command]
async fn resize_compact_window(
    width: f64,
    window: tauri::WebviewWindow,
    state: State<'_, AppState>,
) -> Result<(), String> {
    cancel_pending_layout_save();
    let clamped_w = width.clamp(COMPACT_MIN_W, COMPACT_MAX_W);
    let clamped_h = (clamped_w / COMPACT_ASPECT).round();
    window
        .set_size(Size::Logical(LogicalSize {
            width: clamped_w,
            height: clamped_h,
        }))
        .map_err(|e| format!("Compact resize failed: {e}"))?;
    let snap = snapshot_window_bounds(&window);
    {
        let mut cfg = state.config.lock().await;
        if let Some(ref s) = snap {
            apply_window_bounds(s, &mut cfg.window_layout);
        }
        save_config_disk(&state.config_path, &cfg);
    }
    Ok(())
}

#[tauri::command]
async fn set_always_on_top(on_top: bool, window: tauri::WebviewWindow) -> Result<(), String> {
    window
        .set_always_on_top(on_top)
        .map_err(|e| format!("set_always_on_top failed: {e}"))
}

#[tauri::command]
async fn minimize_window(window: tauri::WebviewWindow) -> Result<(), String> {
    UI_SURFACE_ACTIVE.store(false, Ordering::Relaxed);
    window
        .minimize()
        .map_err(|e| format!("Minimize failed: {e}"))
}

#[tauri::command]
async fn get_window_state(window: tauri::WebviewWindow) -> Result<WindowFrameState, String> {
    let st = query_window_state(&window);
    #[cfg(target_os = "windows")]
    window_frame::win32_sync_dwm_frame(&window, CURRENT_WINDOW_IS_FULL.load(Ordering::Relaxed));
    Ok(st)
}

#[tauri::command]
async fn toggle_maximize_window(window: tauri::WebviewWindow) -> Result<WindowFrameState, String> {
    if window.is_fullscreen().unwrap_or(false) {
        let _ = window.set_fullscreen(false);
    } else if query_window_state(&window).maximized {
        let _ = window.unmaximize();
    } else {
        let _ = window.maximize();
    }
    Ok(emit_window_state_if_changed(&window, true))
}

#[tauri::command]
async fn toggle_fullscreen_window(window: tauri::WebviewWindow) -> Result<WindowFrameState, String> {
    let next = !window.is_fullscreen().unwrap_or(false);
    let _ = window.set_fullscreen(next);
    Ok(emit_window_state_if_changed(&window, true))
}

#[tauri::command]
async fn hide_to_tray(app: AppHandle) -> Result<(), String> {
    hide_main_window_to_tray(&app);
    Ok(())
}

#[tauri::command]
fn set_ui_surface_active(active: bool) {
    UI_SURFACE_ACTIVE.store(active, Ordering::Relaxed);
}

#[tauri::command]
fn get_app_version() -> String {
    env!("CARGO_PKG_VERSION").to_string()
}

/// Flush window bounds off-lock, signal background loops, pause/terminate all active download
/// child processes, persist `config.json` atomically, and exit cleanly via `app.exit(0)` so the
/// hidden `tray-menu` window can never keep the process alive headless.
async fn finish_quit(app: AppHandle) {
    APP_EXITING.store(true, Ordering::Relaxed);
    UI_SURFACE_ACTIVE.store(false, Ordering::Relaxed);
    cancel_pending_layout_save();
    let snap = app
        .get_webview_window("main")
        .and_then(|win| snapshot_window_bounds(&win));
    let state = app.state::<AppState>();
    state.queue.notify_shutdown();
    let _ = state.queue.pause_all(&app).await;
    {
        let mut cfg = state.config.lock().await;
        if let Some(ref s) = snap {
            apply_window_bounds(s, &mut cfg.window_layout);
        }
        save_config_disk(&state.config_path, &cfg);
    }
    if let Some(tw) = app.get_webview_window("tray-menu") {
        let _ = tw.hide();
    }
    app.exit(0);
}

#[tauri::command]
async fn install_app_update(
    portable_url: String,
    setup_url: String,
    fallback_url: String,
    app: AppHandle,
) -> Result<String, String> {
    let app_for_exit = app.clone();
    let outcome = updater::install_app_update_inner(
        portable_url,
        setup_url,
        fallback_url,
        app,
        move || async move {
            APP_EXITING.store(true, Ordering::Relaxed);
            UI_SURFACE_ACTIVE.store(false, Ordering::Relaxed);
            cancel_pending_layout_save();
            let snap = app_for_exit
                .get_webview_window("main")
                .and_then(|win| snapshot_window_bounds(&win));
            let state = app_for_exit.state::<AppState>();
            state.queue.notify_shutdown();
            let _ = state.queue.pause_all(&app_for_exit).await;
            let mut cfg = state.config.lock().await;
            if let Some(ref s) = snap {
                apply_window_bounds(s, &mut cfg.window_layout);
            }
            save_config_disk(&state.config_path, &cfg);
        },
    )
    .await?;
    Ok(outcome.to_string())
}

#[tauri::command]
async fn quit_app(app: AppHandle) -> Result<(), String> {
    finish_quit(app).await;
    Ok(())
}

#[tauri::command]
async fn get_tray_menu_state(app: AppHandle) -> Result<TrayMenuState, String> {
    Ok(build_tray_menu_state_async(&app).await)
}

#[tauri::command]
async fn hide_tray_menu(app: AppHandle) -> Result<(), String> {
    if let Some(w) = app.get_webview_window("tray-menu") {
        let _ = w.hide();
    }
    Ok(())
}

#[tauri::command]
async fn tray_menu_action(
    action: String,
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<(), String> {
    if let Some(w) = app.get_webview_window("tray-menu") {
        let _ = w.hide();
    }
    match action.as_str() {
        "show" => show_main_window(&app),
        "toggle_mode" => {
            show_main_window(&app);
            if let Some(win) = app.get_webview_window("main") {
                let _ = win.emit("tray-toggle-mode", ());
            }
        }
        "paste_download" => {
            let res = paste_and_quick_download(None, app.clone(), state).await;
            if let Some(win) = app.get_webview_window("main") {
                match res {
                    Ok(n) => {
                        let _ = win.emit("toast-message", format!("Queued {n} URL(s) from clipboard"));
                    }
                    Err(err) => {
                        show_main_window(&app);
                        let _ = win.emit("toast-message", err);
                    }
                }
            }
        }
        "open_folder" => {
            let dir = state.config.lock().await.default_options.output_dir.clone();
            let _ = std::fs::create_dir_all(&dir);
            let _ = open_path_in_os(&dir, false);
        }
        "quit" => {
            finish_quit(app).await;
        }
        _ => {}
    }
    Ok(())
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct SystemAppearance {
    accent: Option<i32>,
    reduce_transparency: bool,
}

#[tauri::command]
fn get_system_appearance() -> SystemAppearance {
    #[cfg(target_os = "macos")]
    {
        let accent = std::process::Command::new("defaults")
            .args(["read", "-g", "AppleAccentColor"])
            .output()
            .ok()
            .filter(|o| o.status.success())
            .and_then(|o| String::from_utf8_lossy(&o.stdout).trim().parse::<i32>().ok());
        let reduce_transparency = std::process::Command::new("defaults")
            .args(["read", "com.apple.universalaccess", "reduceTransparency"])
            .output()
            .ok()
            .filter(|o| o.status.success())
            .map(|o| String::from_utf8_lossy(&o.stdout).trim() == "1")
            .unwrap_or(false);
        return SystemAppearance {
            accent,
            reduce_transparency,
        };
    }
    #[cfg(not(target_os = "macos"))]
    {
        SystemAppearance {
            accent: None,
            reduce_transparency: false,
        }
    }
}

#[tauri::command]
fn get_system_accent() -> Option<i32> {
    get_system_appearance().accent
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_clipboard_manager::init());

    #[cfg(not(target_os = "macos"))]
    let builder = builder.plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
        show_main_window(app);
    }));

    builder
        .invoke_handler(tauri::generate_handler![
            get_engine_status,
            install_engine,
            inspect_media,
            enqueue_downloads,
            get_queue_state,
            pause_job,
            pause_all_jobs,
            resume_job,
            resume_all_jobs,
            retry_all_failed_jobs,
            cancel_job,
            remove_job,
            clear_finished_jobs,
            set_max_concurrent,
            get_history,
            clear_history,
            remove_history_item,
            get_config,
            save_default_options,
            save_engine_overrides,
            save_ui_prefs,
            pick_output_folder,
            pick_cookies_file,
            open_file,
            reveal_in_folder,
            open_output_folder,
            read_clipboard_text,
            paste_and_quick_download,
            set_window_size,
            resize_compact_window,
            set_always_on_top,
            minimize_window,
            get_window_state,
            toggle_maximize_window,
            toggle_fullscreen_window,
            hide_to_tray,
            quit_app,
            get_tray_menu_state,
            hide_tray_menu,
            tray_menu_action,
            get_system_appearance,
            get_system_accent,
            set_ui_surface_active,
            get_app_version,
            install_app_update,
            updater::open_external_url,
        ])
        .setup(|app| {
            let cfg_dir = app.path().app_config_dir().ok();
            let config_path = cfg_dir.as_ref().map(|d| d.join("config.json"));
            let history_path = cfg_dir.as_ref().map(|d| d.join("history.json"));
            let managed_bin_dir = app
                .path()
                .app_data_dir()
                .unwrap_or_else(|_| PathBuf::from("."))
                .join("bin");

            let persisted = load_config(&config_path);
            let saved_layout = persisted.window_layout.clone();
            let saved_ui_prefs = persisted.ui_prefs.clone();
            let queue = QueueManager::new(
                history_path,
                managed_bin_dir.clone(),
                persisted.engine_overrides.clone(),
                persisted.max_concurrent,
            );
            queue.spawn_background_loops(app.handle().clone());

            let initial_custom_dir = persisted
                .engine_overrides
                .custom_bin_dir
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(PathBuf::from);
            let initial_engine_ready =
                resolve_all_paths(initial_custom_dir.as_deref(), &managed_bin_dir).is_ok();

            app.manage(AppState {
                config: Arc::new(Mutex::new(persisted)),
                config_path,
                managed_bin_dir,
                queue,
                engine_ready_cached: AtomicBool::new(initial_engine_ready),
            });

            if let Some(window) = app.get_webview_window("main") {
                let start_compact = saved_layout.mode.as_deref() == Some("compact");
                CURRENT_WINDOW_IS_FULL.store(!start_compact, Ordering::Relaxed);
                #[cfg(target_os = "windows")]
                window_frame::win32_sync_dwm_frame(&window, !start_compact);
                #[cfg(target_os = "macos")]
                window_frame::macos_sync_window_mode(&window, !start_compact);

                let scale = window.scale_factor().unwrap_or(1.0);
                if start_compact {
                    let pref_w = saved_ui_prefs
                        .get("compactWidth")
                        .and_then(|v| v.as_f64())
                        .unwrap_or(COMPACT_DEFAULT_W)
                        .clamp(COMPACT_MIN_W, COMPACT_MAX_W);
                    let pref_h = (pref_w / COMPACT_ASPECT).round();
                    let phys_w = saved_layout
                        .compact
                        .width
                        .map(|v| v as i32)
                        .unwrap_or_else(|| (pref_w * scale).round() as i32)
                        .max((COMPACT_MIN_W * scale).round() as i32);
                    let phys_h = saved_layout
                        .compact
                        .height
                        .map(|v| v as i32)
                        .unwrap_or_else(|| (pref_h * scale).round() as i32)
                        .max(((COMPACT_MIN_W / COMPACT_ASPECT).round() * scale).round() as i32);

                    let _ = window.set_resizable(false);
                    let _ = window.set_min_size(Some(Size::Logical(LogicalSize {
                        width: COMPACT_MIN_W,
                        height: (COMPACT_MIN_W / COMPACT_ASPECT).round(),
                    })));
                    let pinned = saved_ui_prefs
                        .get("pinnedCompact")
                        .and_then(|v| v.as_bool())
                        .unwrap_or(false);
                    let _ = window.set_always_on_top(pinned);

                    if let (Some(sx), Some(sy)) = (saved_layout.compact.x, saved_layout.compact.y) {
                        let pos = validate_window_position(&window, sx, sy, phys_w, phys_h);
                        set_window_rect_atomic(&window, pos, phys_w, phys_h);
                    } else {
                        let _ = window.set_size(Size::Logical(LogicalSize {
                            width: pref_w,
                            height: pref_h,
                        }));
                    }
                } else {
                    let pinned = saved_ui_prefs
                        .get("pinned")
                        .and_then(|v| v.as_bool())
                        .unwrap_or(false);
                    let _ = window.set_always_on_top(pinned);
                    let min_phys_w = (FULL_MIN_W * scale).round() as i32;
                    let min_phys_h = (FULL_MIN_H * scale).round() as i32;
                    if let (Some(sx), Some(sy)) = (saved_layout.full.x, saved_layout.full.y) {
                        let phys_w = saved_layout
                            .full
                            .width
                            .map(|v| (v as i32).max(min_phys_w))
                            .unwrap_or(min_phys_w);
                        let phys_h = saved_layout
                            .full
                            .height
                            .map(|v| (v as i32).max(min_phys_h))
                            .unwrap_or(min_phys_h);
                        let pos = validate_window_position(&window, sx, sy, phys_w, phys_h);
                        set_window_rect_atomic(&window, pos, phys_w, phys_h);
                    }
                    if saved_layout.full.maximized {
                        let _ = window.maximize();
                    }
                }
                WINDOW_LAYOUT_READY.store(true, Ordering::Relaxed);
            }

            let _ = ensure_tray_menu_window(app.handle());

            let mut tray_builder = TrayIconBuilder::with_id("main-tray")
                .tooltip("YT Studio")
                .show_menu_on_left_click(false)
                .on_tray_icon_event(|tray, event| match event {
                    TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    }
                    | TrayIconEvent::DoubleClick {
                        button: MouseButton::Left,
                        ..
                    } => {
                        if let Some(tw) = tray.app_handle().get_webview_window("tray-menu") {
                            let _ = tw.hide();
                        }
                        show_main_window(tray.app_handle());
                    }
                    TrayIconEvent::Click {
                        button: MouseButton::Right,
                        button_state: MouseButtonState::Up,
                        position,
                        ..
                    } => {
                        let app_h = tray.app_handle();
                        if let Some(tw) = ensure_tray_menu_window(app_h) {
                            if let Some(st) = build_tray_menu_state_nonblocking(app_h) {
                                let _ = tw.emit("tray-menu-state", st);
                            } else {
                                // Mutex momentarily contended on GUI thread; push authoritative state asynchronously
                                let app_c = app_h.clone();
                                let tw_c = tw.clone();
                                tauri::async_runtime::spawn(async move {
                                    let st = build_tray_menu_state_async(&app_c).await;
                                    let _ = tw_c.emit("tray-menu-state", st);
                                });
                            }
                            position_and_show_tray_menu(&tw, position);
                        }
                    }
                    _ => {}
                });

            #[cfg(target_os = "macos")]
            {
                tray_builder = tray_builder
                    .icon(macos_tray_template_icon())
                    .icon_as_template(true);
            }
            #[cfg(not(target_os = "macos"))]
            if let Some(icon) = app.default_window_icon().cloned() {
                tray_builder = tray_builder.icon(icon);
            }
            let _ = tray_builder.build(app);

            Ok(())
        })
        .on_window_event(|window, event| {
            if window.label() == "tray-menu" {
                match event {
                    tauri::WindowEvent::Focused(false) => {
                        LAST_TRAY_BLUR_MS.store(now_epoch_ms(), Ordering::Relaxed);
                        let _ = window.hide();
                    }
                    tauri::WindowEvent::CloseRequested { api, .. } => {
                        api.prevent_close();
                        let _ = window.hide();
                    }
                    _ => {}
                }
                return;
            }
            if window.label() != "main" {
                return;
            }
            match event {
                tauri::WindowEvent::Resized(_) | tauri::WindowEvent::Moved(_) => {
                    if let Some(wv) = window.app_handle().get_webview_window("main") {
                        let visible_and_active = wv.is_visible().unwrap_or(true)
                            && !wv.is_minimized().unwrap_or(false);
                        UI_SURFACE_ACTIVE.store(visible_and_active, Ordering::Relaxed);
                        let _ = emit_window_state_if_changed(&wv, false);
                        schedule_window_layout_save(wv);
                    }
                }
                tauri::WindowEvent::CloseRequested { api, .. } => {
                    // Never allow the main window to close on its own while the hidden `tray-menu`
                    // window exists, and never call `blocking_lock()` on the GUI thread.
                    api.prevent_close();
                    let app = window.app_handle().clone();
                    let state = window.state::<AppState>();
                    let pref_key = close_action_pref_key();
                    // Read geometry off-lock first while directly on the GUI thread.
                    let snap = app
                        .get_webview_window("main")
                        .and_then(|wv| snapshot_window_bounds(&wv));

                    match state.config.try_lock() {
                        Ok(mut cfg) => {
                            if let Some(ref s) = snap {
                                apply_window_bounds(s, &mut cfg.window_layout);
                            }
                            save_config_disk(&state.config_path, &cfg);
                            let close_action = cfg
                                .ui_prefs
                                .get(pref_key)
                                .and_then(|v| v.as_str())
                                .map(str::to_string);
                            drop(cfg);

                            match close_action.as_deref() {
                                Some("tray") => hide_main_window_to_tray(&app),
                                Some("quit") => {
                                    tauri::async_runtime::spawn(finish_quit(app));
                                }
                                _ => {
                                    let _ = window.emit("request-close-prompt", ());
                                }
                            }
                        }
                        Err(_) => {
                            // Config mutex was momentarily contended; resolve off the GUI thread cleanly.
                            let win_clone = window.clone();
                            tauri::async_runtime::spawn(async move {
                                let close_action = {
                                    let st = app.state::<AppState>();
                                    let mut cfg = st.config.lock().await;
                                    if let Some(ref s) = snap {
                                        apply_window_bounds(s, &mut cfg.window_layout);
                                    }
                                    save_config_disk(&st.config_path, &cfg);
                                    cfg.ui_prefs
                                        .get(pref_key)
                                        .and_then(|v| v.as_str())
                                        .map(str::to_string)
                                };
                                match close_action.as_deref() {
                                    Some("tray") => hide_main_window_to_tray(&app),
                                    Some("quit") => finish_quit(app).await,
                                    _ => {
                                        let _ = win_clone.emit("request-close-prompt", ());
                                    }
                                }
                            });
                        }
                    };
                }
                _ => {}
            }
        })
        .build(tauri::generate_context!())
        .expect("error while building YT Studio")
        .run(|app_handle, event| {
            match event {
                #[cfg(target_os = "macos")]
                tauri::RunEvent::Reopen { .. } => {
                    show_main_window(app_handle);
                }
                tauri::RunEvent::Exit => {
                    APP_EXITING.store(true, Ordering::Relaxed);
                    UI_SURFACE_ACTIVE.store(false, Ordering::Relaxed);
                    app_handle.state::<AppState>().queue.notify_shutdown();
                }
                _ => {}
            }
        });
}
