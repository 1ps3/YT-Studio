use serde::{Deserialize, Serialize};
use std::sync::atomic::{AtomicBool, AtomicU64, AtomicU8, Ordering};
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Emitter, LogicalSize, Manager, PhysicalPosition, Position, Size};

pub const FULL_MIN_W: f64 = 1180.0;
pub const FULL_MIN_H: f64 = 720.0;

pub const COMPACT_NATIVE_W: f64 = 520.0;
pub const COMPACT_NATIVE_H: f64 = 368.0;
pub const COMPACT_ASPECT: f64 = COMPACT_NATIVE_W / COMPACT_NATIVE_H;
pub const COMPACT_DEFAULT_W: f64 = 520.0;
pub const COMPACT_MIN_W: f64 = 460.0;
pub const COMPACT_MAX_W: f64 = 740.0;

pub const TRAY_MENU_W: f64 = 242.0;
pub const TRAY_MENU_H: f64 = 248.0;

pub static CURRENT_WINDOW_IS_FULL: AtomicBool = AtomicBool::new(true);
pub static WINDOW_LAYOUT_READY: AtomicBool = AtomicBool::new(false);
pub static LAST_TRAY_BLUR_MS: AtomicU64 = AtomicU64::new(0);
pub static UI_SURFACE_ACTIVE: AtomicBool = AtomicBool::new(true);
pub static APP_EXITING: AtomicBool = AtomicBool::new(false);

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct SavedWindowBounds {
    pub x: Option<i32>,
    pub y: Option<i32>,
    pub width: Option<u32>,
    pub height: Option<u32>,
    pub maximized: bool,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct SavedWindowLayout {
    pub mode: Option<String>,
    pub full: SavedWindowBounds,
    pub compact: SavedWindowBounds,
}

#[derive(Debug, Clone, Copy, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WindowFrameState {
    pub mode: &'static str,
    pub maximized: bool,
    pub fullscreen: bool,
    pub snapped: bool,
}

impl WindowFrameState {
    pub fn bits(self) -> u8 {
        let mut b = 0u8;
        if self.mode == "full" {
            b |= 1 << 3;
        }
        if self.maximized {
            b |= 1;
        }
        if self.fullscreen {
            b |= 2;
        }
        if self.snapped {
            b |= 4;
        }
        b
    }
}

pub fn now_epoch_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

pub fn current_window_mode_str() -> &'static str {
    if CURRENT_WINDOW_IS_FULL.load(Ordering::Relaxed) {
        "full"
    } else {
        "compact"
    }
}

#[cfg(target_os = "macos")]
extern "C" {
    fn macos_set_compact_window_style(ns_window_ptr: *mut std::ffi::c_void, is_compact: i32);
}

#[cfg(target_os = "macos")]
pub fn macos_sync_window_mode(window: &tauri::WebviewWindow, is_full: bool) {
    let _ = window.set_shadow(is_full);
    if let Ok(ns_win) = window.ns_window() {
        unsafe {
            macos_set_compact_window_style(ns_win, if is_full { 0 } else { 1 });
        }
    }
}

#[cfg(target_os = "windows")]
pub mod win32_frame {
    use std::ffi::c_void;
    use std::sync::atomic::{AtomicU8, Ordering};

    static LAST_DWM_EDGE_MODE: AtomicU8 = AtomicU8::new(0xFF);

    #[repr(C)]
    #[derive(Clone, Copy, Default)]
    struct Rect {
        left: i32,
        top: i32,
        right: i32,
        bottom: i32,
    }

    #[repr(C)]
    struct MonitorInfo {
        cb_size: u32,
        rc_monitor: Rect,
        rc_work: Rect,
        dw_flags: u32,
    }

    #[repr(C)]
    struct DwmBlurBehind {
        dw_flags: u32,
        f_enable: i32,
        h_rgn_blur: *mut c_void,
        f_transition_on_maximized: i32,
    }

    #[link(name = "user32")]
    extern "system" {
        fn IsZoomed(hwnd: *mut c_void) -> i32;
        fn GetWindowRect(hwnd: *mut c_void, lp_rect: *mut Rect) -> i32;
        fn MonitorFromWindow(hwnd: *mut c_void, dw_flags: u32) -> *mut c_void;
        fn GetMonitorInfoW(h_monitor: *mut c_void, lpmi: *mut MonitorInfo) -> i32;
        fn SetWindowPos(
            hwnd: *mut c_void,
            hwnd_insert_after: *mut c_void,
            x: i32,
            y: i32,
            cx: i32,
            cy: i32,
            u_flags: u32,
        ) -> i32;
    }

    #[link(name = "gdi32")]
    extern "system" {
        fn CreateRectRgn(x1: i32, y1: i32, x2: i32, y2: i32) -> *mut c_void;
        fn DeleteObject(ho: *mut c_void) -> i32;
    }

    #[link(name = "dwmapi")]
    extern "system" {
        fn DwmEnableBlurBehindWindow(
            hwnd: *mut c_void,
            p_blur_behind: *const DwmBlurBehind,
        ) -> i32;
        fn DwmSetWindowAttribute(
            hwnd: *mut c_void,
            dw_attribute: u32,
            pv_attribute: *const c_void,
            cb_attribute: u32,
        ) -> i32;
    }

    const MONITOR_DEFAULTTONEAREST: u32 = 2;
    const DWM_BB_ENABLE: u32 = 0x0000_0001;
    const DWM_BB_BLURREGION: u32 = 0x0000_0002;
    const DWMWA_USE_IMMERSIVE_DARK_MODE: u32 = 20;
    const DWMWA_WINDOW_CORNER_PREFERENCE: u32 = 33;
    const DWMWCP_DEFAULT: u32 = 0;
    const DWMWCP_DONOTROUND: u32 = 1;
    const DWMWA_BORDER_COLOR: u32 = 34;
    const DWMWA_COLOR_DEFAULT: u32 = 0xFFFF_FFFF;
    const DWMWA_COLOR_NONE: u32 = 0xFFFF_FFFE;
    const SWP_NOSIZE: u32 = 0x0001;
    const SWP_NOMOVE: u32 = 0x0002;
    const SWP_NOZORDER: u32 = 0x0004;
    const SWP_NOACTIVATE: u32 = 0x0010;
    const SWP_FRAMECHANGED: u32 = 0x0020;

    pub fn is_zoomed(hwnd: *mut c_void) -> bool {
        unsafe { IsZoomed(hwnd) != 0 }
    }

    pub fn is_snapped(hwnd: *mut c_void) -> bool {
        unsafe {
            let mut wr = Rect::default();
            if GetWindowRect(hwnd, &mut wr) == 0 {
                return false;
            }
            let hmon = MonitorFromWindow(hwnd, MONITOR_DEFAULTTONEAREST);
            if hmon.is_null() {
                return false;
            }
            let mut mi = MonitorInfo {
                cb_size: std::mem::size_of::<MonitorInfo>() as u32,
                rc_monitor: Rect::default(),
                rc_work: Rect::default(),
                dw_flags: 0,
            };
            if GetMonitorInfoW(hmon, &mut mi) == 0 {
                return false;
            }
            let work = mi.rc_work;
            let work_h = work.bottom - work.top;
            let win_h = wr.bottom - wr.top;
            let full_height = win_h >= work_h - 12 && (wr.top - work.top).abs() <= 12;
            let touches_side =
                (wr.left - work.left).abs() <= 12 || (wr.right - work.right).abs() <= 12;
            full_height && touches_side
        }
    }

    pub fn apply_mode_dwm(hwnd: *mut c_void, native_full_frame: bool) {
        let mode = if native_full_frame { 1 } else { 0 };
        if LAST_DWM_EDGE_MODE.swap(mode, Ordering::Relaxed) == mode {
            return;
        }
        unsafe {
            let dark: i32 = 1;
            let _ = DwmSetWindowAttribute(
                hwnd,
                DWMWA_USE_IMMERSIVE_DARK_MODE,
                (&dark as *const i32).cast(),
                std::mem::size_of::<i32>() as u32,
            );

            if native_full_frame {
                let bb = DwmBlurBehind {
                    dw_flags: DWM_BB_ENABLE,
                    f_enable: 0,
                    h_rgn_blur: std::ptr::null_mut(),
                    f_transition_on_maximized: 0,
                };
                let _ = DwmEnableBlurBehindWindow(hwnd, &bb);

                let corner = DWMWCP_DEFAULT;
                let _ = DwmSetWindowAttribute(
                    hwnd,
                    DWMWA_WINDOW_CORNER_PREFERENCE,
                    (&corner as *const u32).cast(),
                    std::mem::size_of::<u32>() as u32,
                );
                let border = DWMWA_COLOR_DEFAULT;
                let _ = DwmSetWindowAttribute(
                    hwnd,
                    DWMWA_BORDER_COLOR,
                    (&border as *const u32).cast(),
                    std::mem::size_of::<u32>() as u32,
                );
            } else {
                let corner = DWMWCP_DONOTROUND;
                let _ = DwmSetWindowAttribute(
                    hwnd,
                    DWMWA_WINDOW_CORNER_PREFERENCE,
                    (&corner as *const u32).cast(),
                    std::mem::size_of::<u32>() as u32,
                );
                let border = DWMWA_COLOR_NONE;
                let _ = DwmSetWindowAttribute(
                    hwnd,
                    DWMWA_BORDER_COLOR,
                    (&border as *const u32).cast(),
                    std::mem::size_of::<u32>() as u32,
                );

                let region = CreateRectRgn(0, 0, -1, -1);
                let bb = DwmBlurBehind {
                    dw_flags: DWM_BB_ENABLE | DWM_BB_BLURREGION,
                    f_enable: 1,
                    h_rgn_blur: region,
                    f_transition_on_maximized: 0,
                };
                let _ = DwmEnableBlurBehindWindow(hwnd, &bb);
                if !region.is_null() {
                    let _ = DeleteObject(region);
                }
            }

            SetWindowPos(
                hwnd,
                std::ptr::null_mut(),
                0,
                0,
                0,
                0,
                SWP_NOMOVE | SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE | SWP_FRAMECHANGED,
            );
        }
    }

    pub fn apply_transparent_popup_dwm(hwnd: *mut c_void) {
        unsafe {
            let corner = DWMWCP_DONOTROUND;
            let _ = DwmSetWindowAttribute(
                hwnd,
                DWMWA_WINDOW_CORNER_PREFERENCE,
                (&corner as *const u32).cast(),
                std::mem::size_of::<u32>() as u32,
            );
            let border = DWMWA_COLOR_NONE;
            let _ = DwmSetWindowAttribute(
                hwnd,
                DWMWA_BORDER_COLOR,
                (&border as *const u32).cast(),
                std::mem::size_of::<u32>() as u32,
            );
            let region = CreateRectRgn(0, 0, -1, -1);
            let bb = DwmBlurBehind {
                dw_flags: DWM_BB_ENABLE | DWM_BB_BLURREGION,
                f_enable: 1,
                h_rgn_blur: region,
                f_transition_on_maximized: 0,
            };
            let _ = DwmEnableBlurBehindWindow(hwnd, &bb);
            if !region.is_null() {
                let _ = DeleteObject(region);
            }
        }
    }

    pub fn set_pos_atomic(hwnd: *mut c_void, x: i32, y: i32, w: i32, h: i32) {
        unsafe {
            SetWindowPos(
                hwnd,
                std::ptr::null_mut(),
                x,
                y,
                w,
                h,
                SWP_NOZORDER | SWP_NOACTIVATE,
            );
        }
    }
}

#[cfg(target_os = "windows")]
pub fn win32_sync_dwm_frame(window: &tauri::WebviewWindow, native_full_frame: bool) {
    let _ = window.set_shadow(native_full_frame);
    if let Ok(hwnd) = window.hwnd() {
        win32_frame::apply_mode_dwm(hwnd.0, native_full_frame);
    }
}

pub fn set_window_rect_atomic(
    window: &tauri::WebviewWindow,
    pos: PhysicalPosition<i32>,
    phys_w: i32,
    phys_h: i32,
) {
    #[cfg(target_os = "windows")]
    if let Ok(hwnd) = window.hwnd() {
        win32_frame::set_pos_atomic(hwnd.0, pos.x, pos.y, phys_w, phys_h);
        return;
    }
    let _ = window.set_position(Position::Physical(pos));
    let _ = window.set_size(Size::Physical(tauri::PhysicalSize::new(
        phys_w.max(1) as u32,
        phys_h.max(1) as u32,
    )));
}

pub fn validate_window_position(
    window: &tauri::WebviewWindow,
    x: i32,
    y: i32,
    phys_w: i32,
    phys_h: i32,
) -> PhysicalPosition<i32> {
    if let Ok(monitors) = window.available_monitors() {
        let min_visible_w = phys_w.min(80).max(1);
        let min_visible_h = phys_h.min(50).max(1);
        for m in &monitors {
            let mp = m.position();
            let ms = m.size();
            let ml = mp.x;
            let mt = mp.y;
            let mr = ml + ms.width as i32;
            let mb = mt + ms.height as i32;
            let overlap_x = (x + phys_w).min(mr) - x.max(ml);
            let overlap_y = (y + phys_h).min(mb) - y.max(mt);
            if overlap_x >= min_visible_w && overlap_y >= min_visible_h {
                return PhysicalPosition::new(x, y);
            }
        }
        if let Ok(Some(primary)) = window.primary_monitor() {
            let mp = primary.position();
            let ms = primary.size();
            let max_x = mp.x + (ms.width as i32 - phys_w).max(0);
            let max_y = mp.y + (ms.height as i32 - phys_h).max(0);
            return PhysicalPosition::new(x.clamp(mp.x, max_x), y.clamp(mp.y, max_y));
        }
        if let Some(m) = monitors.first() {
            let mp = m.position();
            let ms = m.size();
            let max_x = mp.x + (ms.width as i32 - phys_w).max(0);
            let max_y = mp.y + (ms.height as i32 - phys_h).max(0);
            return PhysicalPosition::new(x.clamp(mp.x, max_x), y.clamp(mp.y, max_y));
        }
    }
    PhysicalPosition::new(x, y)
}

pub fn query_window_state(window: &tauri::WebviewWindow) -> WindowFrameState {
    let fullscreen = window.is_fullscreen().unwrap_or(false);
    #[cfg(target_os = "windows")]
    let (maximized, snapped) = if let Ok(hwnd) = window.hwnd() {
        let maxed = !fullscreen
            && (win32_frame::is_zoomed(hwnd.0) || window.is_maximized().unwrap_or(false));
        let snap = !fullscreen
            && !maxed
            && window.is_resizable().unwrap_or(true)
            && win32_frame::is_snapped(hwnd.0);
        (maxed, snap)
    } else {
        (!fullscreen && window.is_maximized().unwrap_or(false), false)
    };
    #[cfg(not(target_os = "windows"))]
    let (maximized, snapped) = (!fullscreen && window.is_maximized().unwrap_or(false), false);

    WindowFrameState {
        mode: current_window_mode_str(),
        maximized,
        fullscreen,
        snapped,
    }
}

pub fn emit_window_state_if_changed(
    window: &tauri::WebviewWindow,
    force: bool,
) -> WindowFrameState {
    static LAST_STATE_BITS: AtomicU8 = AtomicU8::new(0xFF);

    let state = query_window_state(window);
    #[cfg(target_os = "windows")]
    win32_sync_dwm_frame(window, CURRENT_WINDOW_IS_FULL.load(Ordering::Relaxed));

    let bits = state.bits();
    if force || LAST_STATE_BITS.swap(bits, Ordering::Relaxed) != bits {
        let _ = window.emit("window-state-changed", state);
    }
    state
}

#[derive(Debug, Clone)]
pub struct WindowBoundsSnapshot {
    pub is_full: bool,
    pub minimized: bool,
    pub state: WindowFrameState,
    pub pos: Option<PhysicalPosition<i32>>,
    pub size: Option<tauri::PhysicalSize<u32>>,
}

/// Snapshot geometry directly from the window WITHOUT holding any application mutex.
/// Safe to call from either the main GUI thread or an async worker before locking config.
pub fn snapshot_window_bounds(window: &tauri::WebviewWindow) -> Option<WindowBoundsSnapshot> {
    if !WINDOW_LAYOUT_READY.load(Ordering::Relaxed) {
        return None;
    }
    let is_full = CURRENT_WINDOW_IS_FULL.load(Ordering::Relaxed);
    let minimized = window.is_minimized().unwrap_or(false);
    let state = query_window_state(window);
    Some(WindowBoundsSnapshot {
        is_full,
        minimized,
        state,
        pos: window.outer_position().ok(),
        size: window.outer_size().ok(),
    })
}

/// Pure in-memory merge of a pre-captured window snapshot into `SavedWindowLayout`.
/// Never touches any OS window APIs, so it is deadlock-free while holding a mutex.
pub fn apply_window_bounds(snap: &WindowBoundsSnapshot, layout: &mut SavedWindowLayout) {
    let is_full = snap.is_full;
    layout.mode = Some(if is_full { "full" } else { "compact" }.to_string());
    if snap.minimized {
        return;
    }
    if is_full {
        layout.full.maximized = snap.state.maximized;
        if !snap.state.maximized && !snap.state.fullscreen && !snap.state.snapped {
            if let (Some(pos), Some(size)) = (snap.pos, snap.size) {
                if pos.x > -30000 && pos.y > -30000 && size.width >= 600 && size.height >= 400 {
                    layout.full.x = Some(pos.x);
                    layout.full.y = Some(pos.y);
                    layout.full.width = Some(size.width);
                    layout.full.height = Some(size.height);
                }
            }
        }
    } else if let (Some(pos), Some(size)) = (snap.pos, snap.size) {
        if pos.x > -30000 && pos.y > -30000 && size.width >= 200 && size.height >= 120 {
            layout.compact.x = Some(pos.x);
            layout.compact.y = Some(pos.y);
            layout.compact.width = Some(size.width);
            layout.compact.height = Some(size.height);
            layout.compact.maximized = false;
        }
    }
}

pub fn hide_main_window_to_tray(app: &AppHandle) {
    UI_SURFACE_ACTIVE.store(false, Ordering::Relaxed);
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.hide();
    }
    #[cfg(target_os = "macos")]
    {
        let _ = app.set_activation_policy(tauri::ActivationPolicy::Accessory);
    }
}

pub fn show_main_window(app: &AppHandle) {
    UI_SURFACE_ACTIVE.store(true, Ordering::Relaxed);
    #[cfg(target_os = "macos")]
    {
        let _ = app.set_activation_policy(tauri::ActivationPolicy::Regular);
    }
    if let Some(win) = app.get_webview_window("main") {
        let _ = win.show();
        let _ = win.unminimize();
        let _ = win.set_focus();
    }
}

pub fn ensure_tray_menu_window(app: &AppHandle) -> Option<tauri::WebviewWindow> {
    if let Some(existing) = app.get_webview_window("tray-menu") {
        return Some(existing);
    }
    let builder = tauri::WebviewWindowBuilder::new(
        app,
        "tray-menu",
        tauri::WebviewUrl::App("tray-menu.html".into()),
    )
    .title("YT Studio Menu")
    .inner_size(TRAY_MENU_W, TRAY_MENU_H)
    .resizable(false)
    .decorations(false)
    .transparent(true)
    .shadow(false)
    .skip_taskbar(true)
    .always_on_top(true)
    .visible(false);

    let win = builder.build().ok()?;
    #[cfg(target_os = "windows")]
    if let Ok(hwnd) = win.hwnd() {
        win32_frame::apply_transparent_popup_dwm(hwnd.0);
    }
    Some(win)
}

pub fn position_and_show_tray_menu(
    tray_win: &tauri::WebviewWindow,
    click_pos: PhysicalPosition<f64>,
) -> bool {
    if tray_win.is_visible().unwrap_or(false) {
        let _ = tray_win.hide();
        return false;
    }
    if now_epoch_ms().saturating_sub(LAST_TRAY_BLUR_MS.load(Ordering::Relaxed)) < 160 {
        return false;
    }

    let scale = tray_win.scale_factor().unwrap_or(1.0);
    let phys_w = (TRAY_MENU_W * scale).round() as i32;
    let phys_h = (TRAY_MENU_H * scale).round() as i32;
    let cx = click_pos.x.round() as i32;
    let cy = click_pos.y.round() as i32;

    let mut target_x = cx - phys_w / 2;
    let mut target_y = cy - phys_h - 6;

    if let Ok(monitors) = tray_win.available_monitors() {
        let hit_mon = monitors
            .iter()
            .find(|m| {
                let mp = m.position();
                let ms = m.size();
                cx >= mp.x
                    && cx < mp.x + ms.width as i32
                    && cy >= mp.y
                    && cy < mp.y + ms.height as i32
            })
            .or_else(|| monitors.first());

        if let Some(mon) = hit_mon {
            let mp = mon.position();
            let ms = mon.size();
            let mon_r = mp.x + ms.width as i32;
            let mon_b = mp.y + ms.height as i32;
            let pad = (8.0 * scale).round() as i32;

            if cy > mp.y + (ms.height as i32) / 2 {
                target_y = cy - phys_h - (6.0 * scale).round() as i32;
            } else {
                target_y = cy + (6.0 * scale).round() as i32;
            }
            target_x = target_x.clamp(mp.x + pad, (mon_r - phys_w - pad).max(mp.x + pad));
            target_y = target_y.clamp(mp.y + pad, (mon_b - phys_h - pad).max(mp.y + pad));
        }
    }

    set_window_rect_atomic(
        tray_win,
        PhysicalPosition::new(target_x, target_y),
        phys_w,
        phys_h,
    );
    let _ = tray_win.show();
    let _ = tray_win.set_focus();
    true
}

pub fn apply_window_mode_resize(
    window: &tauri::WebviewWindow,
    width: f64,
    height: f64,
    min_width: f64,
    min_height: f64,
    anchor_right: bool,
    resizable: bool,
    is_full: bool,
) -> Result<(), String> {
    if is_full != CURRENT_WINDOW_IS_FULL.load(Ordering::Relaxed) {
        if window.is_fullscreen().unwrap_or(false) {
            let _ = window.set_fullscreen(false);
        }
        if window.is_maximized().unwrap_or(false) {
            let _ = window.unmaximize();
        }
    }

    CURRENT_WINDOW_IS_FULL.store(is_full, Ordering::Relaxed);
    #[cfg(target_os = "windows")]
    win32_sync_dwm_frame(window, is_full);
    #[cfg(target_os = "macos")]
    macos_sync_window_mode(window, is_full);

    let scale = window.scale_factor().unwrap_or(1.0);
    let new_w = (width * scale).round() as i32;
    let new_h = (height * scale).round() as i32;

    let mut target_pos = None;
    if anchor_right {
        if let (Ok(pos), Ok(size)) = (window.outer_position(), window.outer_size()) {
            let right_edge = pos.x + size.width as i32;
            let mut next_x = right_edge - new_w;
            let mut next_y = pos.y;
            if let Ok(monitors) = window.available_monitors() {
                if let Some(mon) = monitors.iter().find(|m| {
                    let mp = m.position();
                    let ms = m.size();
                    pos.x >= mp.x
                        && pos.x < mp.x + ms.width as i32
                        && pos.y >= mp.y
                        && pos.y < mp.y + ms.height as i32
                }) {
                    let mp = mon.position();
                    let ms = mon.size();
                    next_x = next_x.clamp(mp.x + 8, (mp.x + ms.width as i32 - new_w - 8).max(mp.x + 8));
                    next_y = next_y.clamp(mp.y + 8, (mp.y + ms.height as i32 - new_h - 8).max(mp.y + 8));
                }
            }
            target_pos = Some(PhysicalPosition::new(next_x, next_y));
        }
    }

    let _ = window.set_resizable(resizable);
    let _ = window.set_min_size(Some(Size::Logical(LogicalSize {
        width: min_width,
        height: min_height,
    })));

    if let Some(pos) = target_pos {
        set_window_rect_atomic(window, pos, new_w, new_h);
    } else {
        window
            .set_size(Size::Logical(LogicalSize { width, height }))
            .map_err(|e| format!("Resize failed: {e}"))?;
    }

    let _ = emit_window_state_if_changed(window, true);
    Ok(())
}
