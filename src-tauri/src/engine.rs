use futures_util::StreamExt;
use serde::{Deserialize, Serialize};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::time::Duration;
use tauri::{AppHandle, Emitter};
use tokio::io::AsyncWriteExt;

#[cfg(target_os = "windows")]
pub const CREATE_NO_WINDOW: u32 = 0x0800_0000;

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct EngineOverrides {
    pub custom_bin_dir: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BinaryInfo {
    pub available: bool,
    pub version: Option<String>,
    /// "custom" | "managed" | "system" | "missing"
    pub source: String,
    pub path: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EngineStatus {
    pub yt_dlp: BinaryInfo,
    pub ffmpeg: BinaryInfo,
    pub ffprobe: BinaryInfo,
    pub deno: BinaryInfo,
    pub managed_dir: String,
    pub ready: bool,
    pub can_mux: bool,
    pub platform: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EngineInstallProgress {
    pub component: String,
    /// "downloading" | "extracting" | "verifying" | "done" | "error"
    pub stage: String,
    pub downloaded_bytes: u64,
    pub total_bytes: Option<u64>,
    pub percent: f64,
    pub message: String,
}

#[derive(Debug, Clone)]
pub struct ResolvedEnginePaths {
    pub yt_dlp: PathBuf,
    pub ffmpeg_dir: Option<PathBuf>,
    pub deno: Option<PathBuf>,
}

pub fn bin_filename(base: &str) -> String {
    #[cfg(target_os = "windows")]
    {
        format!("{base}.exe")
    }
    #[cfg(not(target_os = "windows"))]
    {
        base.to_string()
    }
}

pub fn ytdlp_release_url() -> &'static str {
    #[cfg(target_os = "windows")]
    {
        "https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp.exe"
    }
    #[cfg(target_os = "macos")]
    {
        "https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp_macos"
    }
    #[cfg(all(not(target_os = "windows"), not(target_os = "macos")))]
    {
        "https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp"
    }
}

pub fn ffmpeg_release_url() -> Option<&'static str> {
    #[cfg(target_os = "windows")]
    {
        Some("https://github.com/yt-dlp/FFmpeg-Builds/releases/download/latest/ffmpeg-master-latest-win64-gpl.zip")
    }
    #[cfg(all(target_os = "macos", target_arch = "aarch64"))]
    {
        Some("https://ffmpeg.martin-riedl.de/redirect/latest/macos/arm64/snapshot/ffmpeg.zip")
    }
    #[cfg(all(target_os = "macos", target_arch = "x86_64"))]
    {
        Some("https://ffmpeg.martin-riedl.de/redirect/latest/macos/amd64/release/ffmpeg.zip")
    }
    #[cfg(not(any(
        target_os = "windows",
        all(target_os = "macos", target_arch = "aarch64"),
        all(target_os = "macos", target_arch = "x86_64"),
    )))]
    {
        None
    }
}

pub fn ffprobe_separate_release_url() -> Option<&'static str> {
    #[cfg(all(target_os = "macos", target_arch = "aarch64"))]
    {
        Some("https://ffmpeg.martin-riedl.de/redirect/latest/macos/arm64/snapshot/ffprobe.zip")
    }
    #[cfg(all(target_os = "macos", target_arch = "x86_64"))]
    {
        Some("https://ffmpeg.martin-riedl.de/redirect/latest/macos/amd64/release/ffprobe.zip")
    }
    #[cfg(not(any(
        all(target_os = "macos", target_arch = "aarch64"),
        all(target_os = "macos", target_arch = "x86_64"),
    )))]
    {
        None
    }
}

pub fn deno_release_url() -> Option<&'static str> {
    #[cfg(all(target_os = "windows", target_arch = "x86_64"))]
    {
        Some("https://github.com/denoland/deno/releases/latest/download/deno-x86_64-pc-windows-msvc.zip")
    }
    #[cfg(all(target_os = "macos", target_arch = "aarch64"))]
    {
        Some("https://github.com/denoland/deno/releases/latest/download/deno-aarch64-apple-darwin.zip")
    }
    #[cfg(all(target_os = "macos", target_arch = "x86_64"))]
    {
        Some("https://github.com/denoland/deno/releases/latest/download/deno-x86_64-apple-darwin.zip")
    }
    #[cfg(all(target_os = "linux", target_arch = "x86_64"))]
    {
        Some("https://github.com/denoland/deno/releases/latest/download/deno-x86_64-unknown-linux-gnu.zip")
    }
    #[cfg(not(any(
        all(target_os = "windows", target_arch = "x86_64"),
        all(target_os = "macos", target_arch = "aarch64"),
        all(target_os = "macos", target_arch = "x86_64"),
        all(target_os = "linux", target_arch = "x86_64"),
    )))]
    {
        None
    }
}

fn find_in_path(exe_name: &str) -> Option<PathBuf> {
    let path_var = std::env::var_os("PATH")?;
    for dir in std::env::split_paths(&path_var) {
        let candidate = dir.join(exe_name);
        if candidate.is_file() {
            return Some(candidate);
        }
    }
    #[cfg(target_os = "macos")]
    {
        for extra in ["/opt/homebrew/bin", "/usr/local/bin"] {
            let candidate = Path::new(extra).join(exe_name);
            if candidate.is_file() {
                return Some(candidate);
            }
        }
    }
    None
}

/// Resolution precedence:
/// 1. User custom bin directory (if set)
/// 2. Managed app data bin directory
/// 3. System PATH (and Homebrew paths on macOS)
pub fn resolve_binary(
    base_name: &str,
    custom_dir: Option<&Path>,
    managed_dir: &Path,
) -> (Option<PathBuf>, &'static str) {
    let exe_name = bin_filename(base_name);

    if let Some(cdir) = custom_dir {
        let candidate = cdir.join(&exe_name);
        if candidate.is_file() {
            return (Some(candidate), "custom");
        }
    }

    let managed = managed_dir.join(&exe_name);
    if managed.is_file() {
        return (Some(managed), "managed");
    }

    if let Some(sys) = find_in_path(&exe_name) {
        return (Some(sys), "system");
    }

    (None, "missing")
}

pub fn resolve_all_paths(
    custom_dir: Option<&Path>,
    managed_dir: &Path,
) -> Result<ResolvedEnginePaths, String> {
    let (yt_dlp_opt, _) = resolve_binary("yt-dlp", custom_dir, managed_dir);
    let yt_dlp = yt_dlp_opt.ok_or_else(|| {
        "yt-dlp is not installed yet. Click 'Install Engine' in the topbar or Settings to download it automatically.".to_string()
    })?;

    let (ffmpeg_opt, _) = resolve_binary("ffmpeg", custom_dir, managed_dir);
    let ffmpeg_dir = ffmpeg_opt.and_then(|p| p.parent().map(|d| d.to_path_buf()));

    let (deno_opt, _) = resolve_binary("deno", custom_dir, managed_dir);

    Ok(ResolvedEnginePaths {
        yt_dlp,
        ffmpeg_dir,
        deno: deno_opt,
    })
}

async fn probe_version(path: &Path, args: &[&str]) -> Option<String> {
    let mut cmd = tokio::process::Command::new(path);
    cmd.args(args)
        .stdout(std::process::Stdio::piped())
        .stderr(std::process::Stdio::piped())
        .stdin(std::process::Stdio::null());
    #[cfg(target_os = "windows")]
    cmd.creation_flags(CREATE_NO_WINDOW);

    let out = tokio::time::timeout(Duration::from_secs(15), cmd.output())
        .await
        .ok()?
        .ok()?;
    if !out.status.success() {
        return None;
    }
    let text = String::from_utf8_lossy(&out.stdout);
    let first_line = text.lines().next()?.trim();
    if first_line.is_empty() {
        return None;
    }
    // Extract concise version token for ffmpeg / deno / yt-dlp
    if let Some(rest) = first_line.strip_prefix("ffmpeg version ") {
        return Some(rest.split_whitespace().next().unwrap_or(rest).to_string());
    }
    if let Some(rest) = first_line.strip_prefix("ffprobe version ") {
        return Some(rest.split_whitespace().next().unwrap_or(rest).to_string());
    }
    if let Some(rest) = first_line.strip_prefix("deno ") {
        return Some(rest.split_whitespace().next().unwrap_or(rest).to_string());
    }
    Some(first_line.to_string())
}

async fn inspect_binary(
    base_name: &str,
    version_args: &[&str],
    custom_dir: Option<&Path>,
    managed_dir: &Path,
) -> BinaryInfo {
    let (path_opt, source) = resolve_binary(base_name, custom_dir, managed_dir);
    match path_opt {
        Some(path) => {
            let version = probe_version(&path, version_args).await;
            BinaryInfo {
                available: true,
                version,
                source: source.to_string(),
                path: Some(path.to_string_lossy().to_string()),
            }
        }
        None => BinaryInfo {
            available: false,
            version: None,
            source: "missing".to_string(),
            path: None,
        },
    }
}

pub async fn check_engine_status(
    overrides: &EngineOverrides,
    managed_dir: &Path,
) -> EngineStatus {
    let custom_path = overrides
        .custom_bin_dir
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(PathBuf::from);
    let custom_ref = custom_path.as_deref();

    let (yt_dlp, ffmpeg, ffprobe, deno) = tokio::join!(
        inspect_binary("yt-dlp", &["--version"], custom_ref, managed_dir),
        inspect_binary("ffmpeg", &["-version"], custom_ref, managed_dir),
        inspect_binary("ffprobe", &["-version"], custom_ref, managed_dir),
        inspect_binary("deno", &["--version"], custom_ref, managed_dir),
    );

    let ready = yt_dlp.available;
    let can_mux = yt_dlp.available && ffmpeg.available;

    EngineStatus {
        yt_dlp,
        ffmpeg,
        ffprobe,
        deno,
        managed_dir: managed_dir.to_string_lossy().to_string(),
        ready,
        can_mux,
        platform: std::env::consts::OS.to_string(),
    }
}

fn emit_progress(app: &AppHandle, p: EngineInstallProgress) {
    let _ = app.emit("engine-install-progress", p);
}

#[cfg(unix)]
fn set_executable(path: &Path) -> std::io::Result<()> {
    use std::os::unix::fs::PermissionsExt;
    let mut perms = std::fs::metadata(path)?.permissions();
    perms.set_mode(0o755);
    std::fs::set_permissions(path, perms)
}

#[cfg(not(unix))]
fn set_executable(_path: &Path) -> std::io::Result<()> {
    Ok(())
}

async fn download_to_file(
    app: &AppHandle,
    client: &reqwest::Client,
    url: &str,
    dest: &Path,
    component: &str,
    label: &str,
) -> Result<(), String> {
    emit_progress(
        app,
        EngineInstallProgress {
            component: component.to_string(),
            stage: "downloading".to_string(),
            downloaded_bytes: 0,
            total_bytes: None,
            percent: 0.0,
            message: format!("Connecting for {label}..."),
        },
    );

    let resp = client
        .get(url)
        .send()
        .await
        .map_err(|e| format!("Failed downloading {label}: {e}"))?;

    if !resp.status().is_success() {
        return Err(format!(
            "Failed downloading {label}: HTTP {}",
            resp.status()
        ));
    }

    let total = resp.content_length();
    let mut file = tokio::fs::File::create(dest)
        .await
        .map_err(|e| format!("Could not create temp file for {label}: {e}"))?;

    let mut downloaded: u64 = 0;
    let mut last_emit = std::time::Instant::now();
    let mut stream = resp.bytes_stream();

    while let Some(chunk_res) = stream.next().await {
        let chunk = chunk_res.map_err(|e| format!("Stream interrupted for {label}: {e}"))?;
        file.write_all(&chunk)
            .await
            .map_err(|e| format!("Write error for {label}: {e}"))?;
        downloaded += chunk.len() as u64;

        if last_emit.elapsed() >= Duration::from_millis(90) {
            last_emit = std::time::Instant::now();
            let pct = total
                .filter(|&t| t > 0)
                .map(|t| ((downloaded as f64 / t as f64) * 100.0).min(100.0))
                .unwrap_or(0.0);
            emit_progress(
                app,
                EngineInstallProgress {
                    component: component.to_string(),
                    stage: "downloading".to_string(),
                    downloaded_bytes: downloaded,
                    total_bytes: total,
                    percent: pct,
                    message: format!("Downloading {label}..."),
                },
            );
        }
    }

    file.flush()
        .await
        .map_err(|e| format!("Flush error for {label}: {e}"))?;
    drop(file);

    if downloaded < 1024 {
        let _ = tokio::fs::remove_file(dest).await;
        return Err(format!("Downloaded {label} looks incomplete ({downloaded} bytes)."));
    }

    emit_progress(
        app,
        EngineInstallProgress {
            component: component.to_string(),
            stage: "downloading".to_string(),
            downloaded_bytes: downloaded,
            total_bytes: total.or(Some(downloaded)),
            percent: 100.0,
            message: format!("Downloaded {label}"),
        },
    );

    Ok(())
}

fn atomic_replace(tmp_path: &Path, final_path: &Path) -> Result<(), String> {
    set_executable(tmp_path).map_err(|e| format!("chmod failed: {e}"))?;
    if final_path.exists() {
        let _ = std::fs::remove_file(final_path);
    }
    std::fs::rename(tmp_path, final_path)
        .map_err(|e| format!("Failed moving {} into place: {e}", final_path.display()))?;
    #[cfg(target_os = "macos")]
    {
        let _ = std::process::Command::new("xattr")
            .args(["-d", "com.apple.quarantine"])
            .arg(final_path)
            .output();
    }
    Ok(())
}

fn extract_binaries_from_zip(
    zip_path: &Path,
    managed_dir: &Path,
    wanted_filenames: &[String],
) -> Result<Vec<PathBuf>, String> {
    let file = std::fs::File::open(zip_path)
        .map_err(|e| format!("Failed opening archive {}: {e}", zip_path.display()))?;
    let mut archive = zip::ZipArchive::new(file)
        .map_err(|e| format!("Invalid zip archive {}: {e}", zip_path.display()))?;

    let mut extracted = Vec::new();
    for i in 0..archive.len() {
        let mut entry = archive
            .by_index(i)
            .map_err(|e| format!("Zip entry read error: {e}"))?;
        if entry.is_dir() {
            continue;
        }
        let entry_name = entry.name().replace('\\', "/");
        let base = entry_name.rsplit('/').next().unwrap_or(&entry_name);
        if let Some(target_name) = wanted_filenames
            .iter()
            .find(|w| w.eq_ignore_ascii_case(base))
        {
            let tmp_out = managed_dir.join(format!(".{target_name}.tmp"));
            let final_out = managed_dir.join(target_name);
            let mut out_file = std::fs::File::create(&tmp_out)
                .map_err(|e| format!("Failed creating {}: {e}", tmp_out.display()))?;
            std::io::copy(&mut entry, &mut out_file)
                .map_err(|e| format!("Failed extracting {target_name}: {e}"))?;
            out_file
                .flush()
                .map_err(|e| format!("Flush failed for {target_name}: {e}"))?;
            drop(out_file);
            atomic_replace(&tmp_out, &final_out)?;
            extracted.push(final_out);
        }
    }

    if extracted.is_empty() {
        return Err(format!(
            "Archive did not contain expected binaries: {}",
            wanted_filenames.join(", ")
        ));
    }
    Ok(extracted)
}

pub async fn install_engine_components(
    app: &AppHandle,
    managed_dir: &Path,
    components: &[String],
    overrides: &EngineOverrides,
) -> Result<EngineStatus, String> {
    std::fs::create_dir_all(managed_dir)
        .map_err(|e| format!("Could not create engine directory: {e}"))?;

    let client = reqwest::Client::builder()
        .user_agent("YT-Studio/0.1.0 (+https://github.com/yt-dlp/yt-dlp)")
        .connect_timeout(Duration::from_secs(20))
        .build()
        .map_err(|e| format!("HTTP client error: {e}"))?;

    let want_all = components.is_empty();
    let want_ytdlp = want_all || components.iter().any(|c| c == "yt-dlp" || c == "ytDlp");
    let want_ffmpeg = want_all || components.iter().any(|c| c == "ffmpeg");
    let want_deno = want_all || components.iter().any(|c| c == "deno");

    if want_ytdlp {
        let exe = bin_filename("yt-dlp");
        let tmp = managed_dir.join(format!(".{exe}.tmp"));
        let final_path = managed_dir.join(&exe);
        download_to_file(app, &client, ytdlp_release_url(), &tmp, "yt-dlp", "yt-dlp").await?;
        atomic_replace(&tmp, &final_path)?;
        emit_progress(
            app,
            EngineInstallProgress {
                component: "yt-dlp".to_string(),
                stage: "done".to_string(),
                downloaded_bytes: 0,
                total_bytes: None,
                percent: 100.0,
                message: "yt-dlp installed".to_string(),
            },
        );
    }

    if want_ffmpeg {
        if let Some(url) = ffmpeg_release_url() {
            let zip_tmp = managed_dir.join(".ffmpeg.zip.tmp");
            let separate_probe = ffprobe_separate_release_url();
            let dl_label = if separate_probe.is_some() {
                "FFmpeg"
            } else {
                "FFmpeg + FFprobe"
            };
            download_to_file(app, &client, url, &zip_tmp, "ffmpeg", dl_label).await?;
            emit_progress(
                app,
                EngineInstallProgress {
                    component: "ffmpeg".to_string(),
                    stage: "extracting".to_string(),
                    downloaded_bytes: 0,
                    total_bytes: None,
                    percent: 100.0,
                    message: format!("Extracting {dl_label}..."),
                },
            );
            let managed_owned = managed_dir.to_path_buf();
            let zip_owned = zip_tmp.clone();
            let wanted = if separate_probe.is_some() {
                vec![bin_filename("ffmpeg")]
            } else {
                vec![bin_filename("ffmpeg"), bin_filename("ffprobe")]
            };
            let res = tokio::task::spawn_blocking(move || {
                extract_binaries_from_zip(&zip_owned, &managed_owned, &wanted)
            })
            .await
            .map_err(|e| format!("Extraction task failed: {e}"))?;
            let _ = tokio::fs::remove_file(&zip_tmp).await;
            res?;

            if let Some(probe_url) = separate_probe {
                let probe_zip = managed_dir.join(".ffprobe.zip.tmp");
                download_to_file(app, &client, probe_url, &probe_zip, "ffprobe", "FFprobe").await?;
                emit_progress(
                    app,
                    EngineInstallProgress {
                        component: "ffprobe".to_string(),
                        stage: "extracting".to_string(),
                        downloaded_bytes: 0,
                        total_bytes: None,
                        percent: 100.0,
                        message: "Extracting FFprobe...".to_string(),
                    },
                );
                let managed_owned = managed_dir.to_path_buf();
                let zip_owned = probe_zip.clone();
                let wanted = vec![bin_filename("ffprobe")];
                let res = tokio::task::spawn_blocking(move || {
                    extract_binaries_from_zip(&zip_owned, &managed_owned, &wanted)
                })
                .await
                .map_err(|e| format!("Extraction task failed: {e}"))?;
                let _ = tokio::fs::remove_file(&probe_zip).await;
                res?;
            }

            emit_progress(
                app,
                EngineInstallProgress {
                    component: "ffmpeg".to_string(),
                    stage: "done".to_string(),
                    downloaded_bytes: 0,
                    total_bytes: None,
                    percent: 100.0,
                    message: "FFmpeg + FFprobe installed".to_string(),
                },
            );
        } else {
            let (sys_ff, _) = resolve_binary("ffmpeg", None, managed_dir);
            if sys_ff.is_none() {
                emit_progress(
                    app,
                    EngineInstallProgress {
                        component: "ffmpeg".to_string(),
                        stage: "error".to_string(),
                        downloaded_bytes: 0,
                        total_bytes: None,
                        percent: 0.0,
                        message: "Install ffmpeg via your package manager (e.g. brew install ffmpeg)".to_string(),
                    },
                );
            }
        }
    }

    if want_deno {
        if let Some(url) = deno_release_url() {
            let zip_tmp = managed_dir.join(".deno.zip.tmp");
            download_to_file(app, &client, url, &zip_tmp, "deno", "Deno JS Runtime").await?;
            emit_progress(
                app,
                EngineInstallProgress {
                    component: "deno".to_string(),
                    stage: "extracting".to_string(),
                    downloaded_bytes: 0,
                    total_bytes: None,
                    percent: 100.0,
                    message: "Extracting Deno runtime...".to_string(),
                },
            );
            let managed_owned = managed_dir.to_path_buf();
            let zip_owned = zip_tmp.clone();
            let wanted = vec![bin_filename("deno")];
            let res = tokio::task::spawn_blocking(move || {
                extract_binaries_from_zip(&zip_owned, &managed_owned, &wanted)
            })
            .await
            .map_err(|e| format!("Extraction task failed: {e}"))?;
            let _ = tokio::fs::remove_file(&zip_tmp).await;
            res?;
            emit_progress(
                app,
                EngineInstallProgress {
                    component: "deno".to_string(),
                    stage: "done".to_string(),
                    downloaded_bytes: 0,
                    total_bytes: None,
                    percent: 100.0,
                    message: "Deno JS runtime installed".to_string(),
                },
            );
        }
    }

    Ok(check_engine_status(overrides, managed_dir).await)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn resolves_custom_before_managed() {
        let base = std::env::temp_dir().join(format!("yt_studio_eng_test_{}", uuid::Uuid::new_v4()));
        let custom = base.join("custom");
        let managed = base.join("managed");
        std::fs::create_dir_all(&custom).unwrap();
        std::fs::create_dir_all(&managed).unwrap();

        let exe = bin_filename("yt-dlp");
        std::fs::write(managed.join(&exe), b"managed").unwrap();

        let (p1, src1) = resolve_binary("yt-dlp", Some(&custom), &managed);
        assert_eq!(src1, "managed");
        assert_eq!(p1.unwrap(), managed.join(&exe));

        std::fs::write(custom.join(&exe), b"custom").unwrap();
        let (p2, src2) = resolve_binary("yt-dlp", Some(&custom), &managed);
        assert_eq!(src2, "custom");
        assert_eq!(p2.unwrap(), custom.join(&exe));

        let _ = std::fs::remove_dir_all(&base);
    }

    #[test]
    fn release_urls_are_valid_https() {
        assert!(ytdlp_release_url().starts_with("https://github.com/yt-dlp/yt-dlp/"));
        if let Some(u) = ffmpeg_release_url() {
            assert!(u.starts_with("https://"));
        }
        if let Some(u) = ffprobe_separate_release_url() {
            assert!(u.starts_with("https://"));
        }
        if let Some(u) = deno_release_url() {
            assert!(u.starts_with("https://github.com/denoland/deno/"));
        }
    }
}
