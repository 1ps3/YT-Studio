use crate::apple_music::{is_apple_music_url, resolve_apple_music_download_target};
use crate::engine::{resolve_all_paths, EngineOverrides};
use crate::spotify::{is_spotify_url, resolve_spotify_download_target};
use crate::window_frame::{APP_EXITING, UI_SURFACE_ACTIVE};
use crate::ytdlp::{build_download_args, parse_progress_line, DownloadOptions, DownloadStyle, ParsedLine};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::atomic::{AtomicU8, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Emitter};
use tokio::io::{AsyncBufReadExt, BufReader};
use tokio::sync::{Mutex, Notify};

#[cfg(target_os = "windows")]
use crate::engine::CREATE_NO_WINDOW;

const STOP_RUNNING: u8 = 0;
const STOP_PAUSE: u8 = 1;
const STOP_CANCEL: u8 = 2;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum JobStatus {
    #[default]
    Queued,
    Fetching,
    Downloading,
    Muxing,
    PostProcessing,
    Completed,
    Paused,
    Cancelled,
    Failed,
}

impl JobStatus {
    pub fn is_active(self) -> bool {
        matches!(
            self,
            Self::Fetching | Self::Downloading | Self::Muxing | Self::PostProcessing
        )
    }

    pub fn is_terminal(self) -> bool {
        matches!(self, Self::Completed | Self::Cancelled | Self::Failed)
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DownloadJob {
    pub id: String,
    pub url: String,
    pub title: String,
    pub uploader: Option<String>,
    pub thumbnail: Option<String>,
    pub duration: Option<f64>,
    pub options: DownloadOptions,
    pub status: JobStatus,
    pub phase_label: String,
    pub percent: f64,
    pub speed_bps: Option<f64>,
    pub eta_secs: Option<u64>,
    pub downloaded_bytes: Option<u64>,
    pub total_bytes: Option<u64>,
    pub output_path: Option<String>,
    pub file_size_bytes: Option<u64>,
    pub error: Option<String>,
    pub created_at: u64,
    pub completed_at: Option<u64>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct HistoryEntry {
    pub id: String,
    pub url: String,
    pub title: String,
    pub uploader: Option<String>,
    pub thumbnail: Option<String>,
    pub duration: Option<f64>,
    pub style: String,
    pub quality_label: String,
    pub container: String,
    pub status: JobStatus,
    pub output_path: Option<String>,
    pub file_size_bytes: Option<u64>,
    pub error: Option<String>,
    pub completed_at: u64,
    pub options: DownloadOptions,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EnqueueRequest {
    pub url: String,
    pub title: Option<String>,
    pub uploader: Option<String>,
    pub thumbnail: Option<String>,
    pub duration: Option<f64>,
    pub options: DownloadOptions,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct QueueSnapshot {
    pub jobs: Vec<DownloadJob>,
    pub max_concurrent: usize,
    pub active_count: usize,
    pub queued_count: usize,
    pub aggregate_speed_bps: f64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ThroughputTick {
    pub speed_bps: f64,
    pub active_count: usize,
    pub queued_count: usize,
    pub lead_percent: f64,
    pub lead_title: Option<String>,
    pub lead_eta_secs: Option<u64>,
}

struct ActiveControl {
    pid: Option<u32>,
    stop_mode: Arc<AtomicU8>,
}

struct QueueInner {
    jobs: Vec<DownloadJob>,
    history: Vec<HistoryEntry>,
    max_concurrent: usize,
    active_handles: HashMap<String, ActiveControl>,
    history_path: Option<PathBuf>,
    managed_bin_dir: PathBuf,
    engine_overrides: EngineOverrides,
}

#[derive(Clone)]
pub struct QueueManager {
    inner: Arc<Mutex<QueueInner>>,
    notify: Arc<Notify>,
}

fn now_secs() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

fn load_history(path: &Option<PathBuf>) -> Vec<HistoryEntry> {
    crate::load_json_with_backup(path)
}

fn save_history(path: &Option<PathBuf>, items: &[HistoryEntry]) {
    crate::save_json_atomic(path, items);
}

fn kill_process_tree(pid: u32) {
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        let _ = std::process::Command::new("taskkill")
            .args(["/PID", &pid.to_string(), "/T", "/F"])
            .creation_flags(CREATE_NO_WINDOW)
            .status();
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = std::process::Command::new("kill")
            .args(["-TERM", &pid.to_string()])
            .status();
    }
}

fn describe_quality(opts: &DownloadOptions) -> String {
    use crate::ytdlp::{CodecProfile, DownloadStyle};
    match opts.style {
        DownloadStyle::AudioOnly => {
            let c = opts.container.to_ascii_uppercase();
            if c == "FLAC" || c == "WAV" {
                format!("{c} LOSSLESS")
            } else {
                let br = if opts.audio_bitrate == "0" {
                    "VBR".to_string()
                } else {
                    opts.audio_bitrate.to_ascii_uppercase()
                };
                format!("{c} {br}")
            }
        }
        DownloadStyle::VideoAudio | DownloadStyle::VideoOnly => {
            if opts.codec_profile == CodecProfile::CustomStream {
                match (&opts.custom_video_format_id, &opts.custom_audio_format_id) {
                    (Some(v), Some(a)) => format!("ID {v}+{a}"),
                    (Some(v), None) => format!("ID {v}"),
                    _ => "CUSTOM".to_string(),
                }
            } else {
                let res = if opts.quality_preset == "best" {
                    "BEST".to_string()
                } else {
                    format!("{}p", opts.quality_preset)
                };
                format!("{res} {}", opts.container.to_ascii_uppercase())
            }
        }
    }
}

fn style_key(opts: &DownloadOptions) -> &'static str {
    use crate::ytdlp::DownloadStyle;
    match opts.style {
        DownloadStyle::VideoAudio => "video_audio",
        DownloadStyle::AudioOnly => "audio_only",
        DownloadStyle::VideoOnly => "video_only",
    }
}

impl QueueManager {
    pub fn new(
        history_path: Option<PathBuf>,
        managed_bin_dir: PathBuf,
        engine_overrides: EngineOverrides,
        max_concurrent: usize,
    ) -> Self {
        let history = load_history(&history_path);
        Self {
            inner: Arc::new(Mutex::new(QueueInner {
                jobs: Vec::new(),
                history,
                max_concurrent: max_concurrent.clamp(1, 4),
                active_handles: HashMap::new(),
                history_path,
                managed_bin_dir,
                engine_overrides,
            })),
            notify: Arc::new(Notify::new()),
        }
    }

    pub async fn update_engine_overrides(&self, overrides: EngineOverrides) {
        let mut guard = self.inner.lock().await;
        guard.engine_overrides = overrides;
    }

    pub async fn set_max_concurrent(&self, app: &AppHandle, max_c: usize) -> QueueSnapshot {
        let snap = {
            let mut guard = self.inner.lock().await;
            guard.max_concurrent = max_c.clamp(1, 4);
            Self::build_snapshot(&guard)
        };
        let _ = app.emit("queue-updated", &snap);
        self.notify.notify_one();
        snap
    }

    fn build_snapshot(guard: &QueueInner) -> QueueSnapshot {
        let mut active_count = 0usize;
        let mut queued_count = 0usize;
        let mut aggregate_speed_bps = 0.0f64;

        for j in &guard.jobs {
            if j.status.is_active() {
                active_count += 1;
                if let Some(sp) = j.speed_bps {
                    aggregate_speed_bps += sp;
                }
            } else if j.status == JobStatus::Queued {
                queued_count += 1;
            }
        }

        QueueSnapshot {
            jobs: guard.jobs.clone(),
            max_concurrent: guard.max_concurrent,
            active_count,
            queued_count,
            aggregate_speed_bps,
        }
    }

    pub async fn snapshot(&self) -> QueueSnapshot {
        let guard = self.inner.lock().await;
        Self::build_snapshot(&guard)
    }

    /// Non-blocking active/queued count query for GUI-thread tray menu clicks.
    pub fn try_counts(&self) -> Option<(usize, usize)> {
        let guard = self.inner.try_lock().ok()?;
        let mut active = 0usize;
        let mut queued = 0usize;
        for j in &guard.jobs {
            if j.status.is_active() {
                active += 1;
            } else if j.status == JobStatus::Queued {
                queued += 1;
            }
        }
        Some((active, queued))
    }

    pub async fn history(&self) -> Vec<HistoryEntry> {
        let guard = self.inner.lock().await;
        guard.history.clone()
    }

    pub async fn clear_history(&self, app: &AppHandle) {
        let mut guard = self.inner.lock().await;
        guard.history.clear();
        save_history(&guard.history_path, &guard.history);
        let _ = app.emit("history-updated", &guard.history);
    }

    pub async fn remove_history_item(&self, app: &AppHandle, id: &str) -> Vec<HistoryEntry> {
        let mut guard = self.inner.lock().await;
        guard.history.retain(|h| h.id != id);
        save_history(&guard.history_path, &guard.history);
        let items = guard.history.clone();
        let _ = app.emit("history-updated", &items);
        items
    }

    pub async fn enqueue(&self, app: &AppHandle, items: Vec<EnqueueRequest>) -> QueueSnapshot {
        let snap = {
            let mut guard = self.inner.lock().await;
            let ts = now_secs();
            for item in items {
                let url = item.url.trim().to_string();
                if url.is_empty() {
                    continue;
                }
                let title = item
                    .title
                    .as_deref()
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .map(str::to_string)
                    .unwrap_or_else(|| url.clone());
                guard.jobs.insert(
                    0,
                    DownloadJob {
                        id: uuid::Uuid::new_v4().to_string(),
                        url,
                        title,
                        uploader: item.uploader,
                        thumbnail: item.thumbnail,
                        duration: item.duration,
                        options: item.options,
                        status: JobStatus::Queued,
                        phase_label: "QUEUED".to_string(),
                        percent: 0.0,
                        speed_bps: None,
                        eta_secs: None,
                        downloaded_bytes: None,
                        total_bytes: None,
                        output_path: None,
                        file_size_bytes: None,
                        error: None,
                        created_at: ts,
                        completed_at: None,
                    },
                );
            }
            Self::build_snapshot(&guard)
        };
        let _ = app.emit("queue-updated", &snap);
        self.notify.notify_one();
        snap
    }

    pub async fn pause_job(&self, app: &AppHandle, id: &str) -> QueueSnapshot {
        let pid_to_kill = {
            let mut guard = self.inner.lock().await;
            let mut kill_pid = None;
            if let Some(ctrl) = guard.active_handles.get(id) {
                ctrl.stop_mode.store(STOP_PAUSE, Ordering::SeqCst);
                kill_pid = ctrl.pid;
            }
            if let Some(job) = guard.jobs.iter_mut().find(|j| j.id == id) {
                if job.status == JobStatus::Queued || job.status.is_active() {
                    job.status = JobStatus::Paused;
                    job.phase_label = "PAUSED".to_string();
                    job.speed_bps = None;
                    job.eta_secs = None;
                }
            }
            kill_pid
        };
        if let Some(pid) = pid_to_kill {
            kill_process_tree(pid);
        }
        let snap = self.snapshot().await;
        let _ = app.emit("queue-updated", &snap);
        self.notify.notify_one();
        snap
    }

    pub async fn pause_all(&self, app: &AppHandle) -> QueueSnapshot {
        let pids: Vec<u32> = {
            let mut guard = self.inner.lock().await;
            let mut to_kill = Vec::new();
            for ctrl in guard.active_handles.values() {
                ctrl.stop_mode.store(STOP_PAUSE, Ordering::SeqCst);
                if let Some(pid) = ctrl.pid {
                    to_kill.push(pid);
                }
            }
            for job in &mut guard.jobs {
                if job.status == JobStatus::Queued || job.status.is_active() {
                    job.status = JobStatus::Paused;
                    job.phase_label = "PAUSED".to_string();
                    job.speed_bps = None;
                    job.eta_secs = None;
                }
            }
            to_kill
        };
        for pid in pids {
            kill_process_tree(pid);
        }
        let snap = self.snapshot().await;
        let _ = app.emit("queue-updated", &snap);
        snap
    }

    pub async fn resume_job(&self, app: &AppHandle, id: &str) -> QueueSnapshot {
        let snap = {
            let mut guard = self.inner.lock().await;
            if let Some(job) = guard.jobs.iter_mut().find(|j| j.id == id) {
                if matches!(
                    job.status,
                    JobStatus::Paused | JobStatus::Failed | JobStatus::Cancelled
                ) {
                    job.status = JobStatus::Queued;
                    job.phase_label = "QUEUED".to_string();
                    job.error = None;
                    job.speed_bps = None;
                    job.eta_secs = None;
                }
            }
            Self::build_snapshot(&guard)
        };
        let _ = app.emit("queue-updated", &snap);
        self.notify.notify_one();
        snap
    }

    pub async fn resume_all(&self, app: &AppHandle) -> QueueSnapshot {
        let snap = {
            let mut guard = self.inner.lock().await;
            for job in &mut guard.jobs {
                if job.status == JobStatus::Paused {
                    job.status = JobStatus::Queued;
                    job.phase_label = "QUEUED".to_string();
                    job.error = None;
                }
            }
            Self::build_snapshot(&guard)
        };
        let _ = app.emit("queue-updated", &snap);
        self.notify.notify_one();
        snap
    }

    pub async fn retry_all_failed(&self, app: &AppHandle) -> QueueSnapshot {
        let snap = {
            let mut guard = self.inner.lock().await;
            for job in &mut guard.jobs {
                if matches!(job.status, JobStatus::Failed | JobStatus::Cancelled) {
                    job.status = JobStatus::Queued;
                    job.phase_label = "QUEUED".to_string();
                    job.error = None;
                    job.percent = 0.0;
                    job.speed_bps = None;
                    job.eta_secs = None;
                }
            }
            Self::build_snapshot(&guard)
        };
        let _ = app.emit("queue-updated", &snap);
        self.notify.notify_one();
        snap
    }

    pub async fn cancel_job(&self, app: &AppHandle, id: &str) -> QueueSnapshot {
        let pid_to_kill = {
            let mut guard = self.inner.lock().await;
            let mut kill_pid = None;
            if let Some(ctrl) = guard.active_handles.get(id) {
                ctrl.stop_mode.store(STOP_CANCEL, Ordering::SeqCst);
                kill_pid = ctrl.pid;
            }
            if let Some(job) = guard.jobs.iter_mut().find(|j| j.id == id) {
                if !job.status.is_terminal() {
                    job.status = JobStatus::Cancelled;
                    job.phase_label = "CANCELLED".to_string();
                    job.speed_bps = None;
                    job.eta_secs = None;
                    job.completed_at = Some(now_secs());
                }
            }
            kill_pid
        };
        if let Some(pid) = pid_to_kill {
            kill_process_tree(pid);
        }
        let snap = self.snapshot().await;
        let _ = app.emit("queue-updated", &snap);
        self.notify.notify_one();
        snap
    }

    pub async fn remove_job(&self, app: &AppHandle, id: &str) -> QueueSnapshot {
        let _ = self.cancel_job(app, id).await;
        let snap = {
            let mut guard = self.inner.lock().await;
            guard.jobs.retain(|j| j.id != id);
            Self::build_snapshot(&guard)
        };
        let _ = app.emit("queue-updated", &snap);
        snap
    }

    pub async fn clear_finished(&self, app: &AppHandle) -> QueueSnapshot {
        let snap = {
            let mut guard = self.inner.lock().await;
            guard.jobs.retain(|j| !j.status.is_terminal());
            Self::build_snapshot(&guard)
        };
        let _ = app.emit("queue-updated", &snap);
        snap
    }

    pub fn notify_shutdown(&self) {
        self.notify.notify_waiters();
    }

    pub fn spawn_background_loops(&self, app: AppHandle) {
        let mgr_dispatch = self.clone();
        let app_dispatch = app.clone();
        tauri::async_runtime::spawn(async move {
            loop {
                if APP_EXITING.load(Ordering::Relaxed) {
                    break;
                }
                mgr_dispatch.dispatch_pending(&app_dispatch).await;
                if APP_EXITING.load(Ordering::Relaxed) {
                    break;
                }
                mgr_dispatch.notify.notified().await;
            }
        });

        let mgr_tick = self.clone();
        tauri::async_runtime::spawn(async move {
            let mut interval = tokio::time::interval(Duration::from_millis(500));
            let mut idle_ticks = 0u32;
            loop {
                interval.tick().await;
                if APP_EXITING.load(Ordering::Relaxed) {
                    break;
                }
                if !UI_SURFACE_ACTIVE.load(Ordering::Relaxed) {
                    continue;
                }
                let tick = {
                    let guard = mgr_tick.inner.lock().await;
                    let mut speed = 0.0f64;
                    let mut active = 0usize;
                    let mut queued = 0usize;
                    let mut lead_percent = 0.0f64;
                    let mut lead_title = None;
                    let mut lead_eta = None;
                    for j in &guard.jobs {
                        if j.status.is_active() {
                            active += 1;
                            if let Some(sp) = j.speed_bps {
                                speed += sp;
                            }
                            if lead_title.is_none() {
                                lead_percent = j.percent;
                                lead_title = Some(j.title.clone());
                                lead_eta = j.eta_secs;
                            }
                        } else if j.status == JobStatus::Queued {
                            queued += 1;
                        }
                    }
                    ThroughputTick {
                        speed_bps: speed,
                        active_count: active,
                        queued_count: queued,
                        lead_percent,
                        lead_title,
                        lead_eta_secs: lead_eta,
                    }
                };

                if tick.active_count > 0 || tick.queued_count > 0 {
                    idle_ticks = 0;
                    let _ = app.emit("throughput-tick", &tick);
                } else if idle_ticks < 6 {
                    idle_ticks += 1;
                    let _ = app.emit("throughput-tick", &tick);
                }
            }
        });
    }

    async fn dispatch_pending(&self, app: &AppHandle) {
        loop {
            let next_job = {
                let mut guard = self.inner.lock().await;
                let active_count = guard.active_handles.len();
                if active_count >= guard.max_concurrent {
                    None
                } else {
                    // Pick oldest queued job (FIFO from end since newest are inserted at 0)
                    let idx = guard
                        .jobs
                        .iter()
                        .rposition(|j| j.status == JobStatus::Queued);
                    if let Some(i) = idx {
                        let job_id = guard.jobs[i].id.clone();
                        guard.jobs[i].status = JobStatus::Fetching;
                        guard.jobs[i].phase_label = "FETCHING".to_string();
                        guard.jobs[i].error = None;
                        let stop_mode = Arc::new(AtomicU8::new(STOP_RUNNING));
                        guard.active_handles.insert(
                            job_id.clone(),
                            ActiveControl {
                                pid: None,
                                stop_mode: stop_mode.clone(),
                            },
                        );
                        let job_clone = guard.jobs[i].clone();
                        let managed = guard.managed_bin_dir.clone();
                        let overrides = guard.engine_overrides.clone();
                        Some((job_clone, stop_mode, managed, overrides))
                    } else {
                        None
                    }
                }
            };

            let Some((job, stop_mode, managed_dir, overrides)) = next_job else {
                break;
            };

            let snap = self.snapshot().await;
            let _ = app.emit("queue-updated", &snap);

            let mgr = self.clone();
            let app_clone = app.clone();
            tauri::async_runtime::spawn(async move {
                mgr.run_job(app_clone, job, stop_mode, managed_dir, overrides)
                    .await;
            });
        }
    }

    async fn run_job(
        &self,
        app: AppHandle,
        job: DownloadJob,
        stop_mode: Arc<AtomicU8>,
        managed_dir: PathBuf,
        overrides: EngineOverrides,
    ) {
        let custom_dir = overrides
            .custom_bin_dir
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(PathBuf::from);

        let engine_paths = match resolve_all_paths(custom_dir.as_deref(), &managed_dir) {
            Ok(p) => p,
            Err(err) => {
                self.finish_job(&app, &job.id, JobStatus::Failed, None, Some(err))
                    .await;
                return;
            }
        };

        let out_dir = PathBuf::from(job.options.output_dir.trim());
        if !out_dir.as_os_str().is_empty() {
            if let Err(e) = std::fs::create_dir_all(&out_dir) {
                self.finish_job(
                    &app,
                    &job.id,
                    JobStatus::Failed,
                    None,
                    Some(format!("Could not create output folder: {e}")),
                )
                .await;
                return;
            }
        }

        // If this is a Spotify or Apple Music track URL, resolve metadata and match official audio via YouTube search
        let mut effective_url = job.url.clone();
        let mut effective_opts = job.options.clone();
        if is_spotify_url(&job.url) {
            effective_opts.style = DownloadStyle::AudioOnly;
            match resolve_spotify_download_target(&job.url, Some(&job.title)).await {
                Ok((search_query, meta_opt)) => {
                    effective_url = search_query;
                    if let Some(meta) = meta_opt {
                        let snap = {
                            let mut guard = self.inner.lock().await;
                            if let Some(j) = guard.jobs.iter_mut().find(|j| j.id == job.id) {
                                j.title = meta.title;
                                j.uploader = Some(meta.uploader);
                                j.duration = meta.duration;
                                j.thumbnail = meta.thumbnail;
                                j.options.style = DownloadStyle::AudioOnly;
                                j.phase_label = "MATCHING YT".to_string();
                            }
                            Self::build_snapshot(&guard)
                        };
                        let _ = app.emit("queue-updated", &snap);
                    }
                }
                Err(err) => {
                    self.finish_job(&app, &job.id, JobStatus::Failed, None, Some(err))
                        .await;
                    return;
                }
            }
        } else if is_apple_music_url(&job.url) {
            effective_opts.style = DownloadStyle::AudioOnly;
            match resolve_apple_music_download_target(&job.url, Some(&job.title)).await {
                Ok((search_query, meta_opt)) => {
                    effective_url = search_query;
                    if let Some(meta) = meta_opt {
                        let snap = {
                            let mut guard = self.inner.lock().await;
                            if let Some(j) = guard.jobs.iter_mut().find(|j| j.id == job.id) {
                                j.title = meta.title;
                                j.uploader = Some(meta.uploader);
                                j.duration = meta.duration;
                                j.thumbnail = meta.thumbnail;
                                j.options.style = DownloadStyle::AudioOnly;
                                j.phase_label = "MATCHING YT".to_string();
                            }
                            Self::build_snapshot(&guard)
                        };
                        let _ = app.emit("queue-updated", &snap);
                    }
                }
                Err(err) => {
                    self.finish_job(&app, &job.id, JobStatus::Failed, None, Some(err))
                        .await;
                    return;
                }
            }
        }

        let args = build_download_args(&effective_url, &effective_opts, &engine_paths);
        let mut cmd = tokio::process::Command::new(&engine_paths.yt_dlp);
        cmd.args(&args)
            .stdout(std::process::Stdio::piped())
            .stderr(std::process::Stdio::piped())
            .stdin(std::process::Stdio::null());
        #[cfg(target_os = "windows")]
        cmd.creation_flags(CREATE_NO_WINDOW);

        let mut child = match cmd.spawn() {
            Ok(c) => c,
            Err(e) => {
                self.finish_job(
                    &app,
                    &job.id,
                    JobStatus::Failed,
                    None,
                    Some(format!("Failed starting yt-dlp: {e}")),
                )
                .await;
                return;
            }
        };

        let pid = child.id();
        {
            let mut guard = self.inner.lock().await;
            if let Some(ctrl) = guard.active_handles.get_mut(&job.id) {
                ctrl.pid = pid;
            }
        }

        // Check if user paused/cancelled before spawn registered pid
        if stop_mode.load(Ordering::SeqCst) != STOP_RUNNING {
            if let Some(p) = pid {
                kill_process_tree(p);
            }
        }

        let stdout = child.stdout.take();
        let stderr = child.stderr.take();

        let err_buf = Arc::new(Mutex::new(Vec::<String>::new()));
        let final_output = Arc::new(Mutex::new(None::<String>));
        let last_emit = Arc::new(Mutex::new(Instant::now() - Duration::from_secs(1)));

        let handle_line = |line: String,
                           mgr: QueueManager,
                           app_h: AppHandle,
                           job_id: String,
                           final_out: Arc<Mutex<Option<String>>>,
                           last_em: Arc<Mutex<Instant>>,
                           errs: Option<Arc<Mutex<Vec<String>>>>| async move {
            if let Some(parsed) = parse_progress_line(&line) {
                let mut force_emit = false;
                {
                    let mut guard = mgr.inner.lock().await;
                    if let Some(j) = guard.jobs.iter_mut().find(|j| j.id == job_id) {
                        if j.status == JobStatus::Paused || j.status == JobStatus::Cancelled {
                            return;
                        }
                        match parsed {
                            ParsedLine::Meta { title, uploader } => {
                                let title_is_raw = j.title == j.url
                                    || j.title.starts_with("http://")
                                    || j.title.starts_with("https://")
                                    || j.title.starts_with("spotify:");
                                if title_is_raw {
                                    if let Some(t) = title {
                                        j.title = t;
                                        force_emit = true;
                                    }
                                }
                                if j.uploader.is_none() {
                                    if let Some(u) = uploader {
                                        j.uploader = Some(u);
                                        force_emit = true;
                                    }
                                }
                            }
                            ParsedLine::Download {
                                percent,
                                speed_bps,
                                eta_secs,
                                downloaded_bytes,
                                total_bytes,
                                ext,
                            } => {
                                if j.status != JobStatus::Downloading {
                                    j.status = JobStatus::Downloading;
                                    force_emit = true;
                                }
                                j.percent = percent;
                                j.speed_bps = speed_bps;
                                j.eta_secs = eta_secs;
                                j.downloaded_bytes = downloaded_bytes;
                                j.total_bytes = total_bytes;
                                j.phase_label = match ext {
                                    Some(e) => format!("DL · {}", e.to_ascii_uppercase()),
                                    None => "DOWNLOADING".to_string(),
                                };
                            }
                            ParsedLine::PostProcess {
                                status,
                                postprocessor,
                            } => {
                                force_emit = true;
                                let low = postprocessor.to_ascii_lowercase();
                                if low.contains("merg") || low.contains("remux") {
                                    j.status = JobStatus::Muxing;
                                    j.phase_label = "MUXING".to_string();
                                } else {
                                    j.status = JobStatus::PostProcessing;
                                    j.phase_label = if status == "finished" {
                                        "FINALIZING".to_string()
                                    } else {
                                        "POST-PROCESS".to_string()
                                    };
                                }
                                j.speed_bps = None;
                                j.eta_secs = None;
                                j.percent = 99.5;
                            }
                            ParsedLine::OutputFile(path) => {
                                *final_out.lock().await = Some(path.clone());
                                if j.title == j.url
                                    || j.title.starts_with("http://")
                                    || j.title.starts_with("https://")
                                {
                                    if let Some(stem) = PathBuf::from(&path)
                                        .file_stem()
                                        .and_then(|s| s.to_str())
                                        .filter(|s| !s.trim().is_empty())
                                    {
                                        j.title = stem.to_string();
                                    }
                                }
                                j.output_path = Some(path);
                                force_emit = true;
                            }
                        }
                    }
                }

                let should_emit = if force_emit {
                    *last_em.lock().await = Instant::now();
                    true
                } else {
                    let mut le = last_em.lock().await;
                    if le.elapsed() >= Duration::from_millis(120) {
                        *le = Instant::now();
                        true
                    } else {
                        false
                    }
                };
                if should_emit {
                    let snap = mgr.snapshot().await;
                    let _ = app_h.emit("queue-updated", &snap);
                }
            } else if let Some(eb_arc) = errs {
                let t = line.trim();
                if !t.is_empty() {
                    let mut eb = eb_arc.lock().await;
                    eb.push(t.to_string());
                    if eb.len() > 25 {
                        eb.remove(0);
                    }
                }
            }
        };

        let stderr_task = {
            let mgr = self.clone();
            let app_h = app.clone();
            let jid = job.id.clone();
            let fo = final_output.clone();
            let le = last_emit.clone();
            let eb = err_buf.clone();
            tokio::spawn(async move {
                if let Some(se) = stderr {
                    let mut reader = BufReader::new(se).lines();
                    while let Ok(Some(line)) = reader.next_line().await {
                        handle_line(
                            line,
                            mgr.clone(),
                            app_h.clone(),
                            jid.clone(),
                            fo.clone(),
                            le.clone(),
                            Some(eb.clone()),
                        )
                        .await;
                    }
                }
            })
        };

        if let Some(so) = stdout {
            let mut reader = BufReader::new(so).lines();
            while let Ok(Some(line)) = reader.next_line().await {
                handle_line(
                    line,
                    self.clone(),
                    app.clone(),
                    job.id.clone(),
                    final_output.clone(),
                    last_emit.clone(),
                    None,
                )
                .await;
            }
        }

        let exit_status = child.wait().await;
        let _ = stderr_task.await;
        let final_output_path = final_output.lock().await.clone();

        let stop = stop_mode.load(Ordering::SeqCst);
        if stop == STOP_PAUSE {
            self.finish_job(&app, &job.id, JobStatus::Paused, final_output_path, None)
                .await;
            return;
        }
        if stop == STOP_CANCEL {
            self.finish_job(&app, &job.id, JobStatus::Cancelled, None, None)
                .await;
            return;
        }

        match exit_status {
            Ok(st) if st.success() => {
                self.finish_job(&app, &job.id, JobStatus::Completed, final_output_path, None)
                    .await;
            }
            Ok(st) => {
                let errs = err_buf.lock().await;
                let msg = errs
                    .iter()
                    .rev()
                    .find(|l| l.contains("ERROR:"))
                    .or_else(|| errs.last())
                    .cloned()
                    .unwrap_or_else(|| format!("yt-dlp exited with status {st}"));
                self.finish_job(&app, &job.id, JobStatus::Failed, final_output_path, Some(msg))
                    .await;
            }
            Err(e) => {
                self.finish_job(
                    &app,
                    &job.id,
                    JobStatus::Failed,
                    None,
                    Some(format!("Process wait error: {e}")),
                )
                .await;
            }
        }
    }

    async fn finish_job(
        &self,
        app: &AppHandle,
        id: &str,
        status: JobStatus,
        output_path: Option<String>,
        error: Option<String>,
    ) {
        let file_size = output_path
            .as_deref()
            .and_then(|p| std::fs::metadata(p).ok())
            .map(|m| m.len());

        let (snap, history_opt) = {
            let mut guard = self.inner.lock().await;
            guard.active_handles.remove(id);
            let ts = now_secs();
            let mut pushed_history = false;

            if let Some(job) = guard.jobs.iter_mut().find(|j| j.id == id) {
                job.status = status;
                job.speed_bps = None;
                job.eta_secs = None;
                if let Some(p) = output_path {
                    job.output_path = Some(p);
                }
                if let Some(sz) = file_size {
                    job.file_size_bytes = Some(sz);
                }
                job.error = error;
                match status {
                    JobStatus::Completed => {
                        job.percent = 100.0;
                        job.phase_label = "COMPLETED".to_string();
                        job.completed_at = Some(ts);
                    }
                    JobStatus::Paused => {
                        job.phase_label = "PAUSED".to_string();
                    }
                    JobStatus::Cancelled => {
                        job.phase_label = "CANCELLED".to_string();
                        job.completed_at = Some(ts);
                    }
                    JobStatus::Failed => {
                        job.phase_label = "FAILED".to_string();
                        job.completed_at = Some(ts);
                    }
                    _ => {}
                }

                if matches!(status, JobStatus::Completed | JobStatus::Failed) {
                    let entry = HistoryEntry {
                        id: job.id.clone(),
                        url: job.url.clone(),
                        title: job.title.clone(),
                        uploader: job.uploader.clone(),
                        thumbnail: job.thumbnail.clone(),
                        duration: job.duration,
                        style: style_key(&job.options).to_string(),
                        quality_label: describe_quality(&job.options),
                        container: job.options.container.to_ascii_uppercase(),
                        status,
                        output_path: job.output_path.clone(),
                        file_size_bytes: job.file_size_bytes,
                        error: job.error.clone(),
                        completed_at: ts,
                        options: job.options.clone(),
                    };
                    guard.history.insert(0, entry);
                    if guard.history.len() > 500 {
                        guard.history.truncate(500);
                    }
                    save_history(&guard.history_path, &guard.history);
                    pushed_history = true;
                }
            }

            let hist = if pushed_history {
                Some(guard.history.clone())
            } else {
                None
            };
            (Self::build_snapshot(&guard), hist)
        };

        let _ = app.emit("queue-updated", &snap);
        if let Some(hist) = history_opt {
            let _ = app.emit("history-updated", &hist);
        }
        self.notify.notify_one();
    }
}
