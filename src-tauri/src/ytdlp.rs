use crate::engine::ResolvedEnginePaths;
use serde::{Deserialize, Serialize};
use std::collections::BTreeSet;
use std::time::Duration;

#[cfg(target_os = "windows")]
use crate::engine::CREATE_NO_WINDOW;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum DownloadStyle {
    VideoAudio,
    AudioOnly,
    VideoOnly,
}

impl Default for DownloadStyle {
    fn default() -> Self {
        Self::VideoAudio
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum CodecProfile {
    UniversalH264,
    BestModern,
    CustomStream,
}

impl Default for CodecProfile {
    fn default() -> Self {
        Self::UniversalH264
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum SubtitlesMode {
    Off,
    Embed,
    SaveSrt,
    SaveVtt,
}

impl Default for SubtitlesMode {
    fn default() -> Self {
        Self::Off
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ChaptersMode {
    Off,
    Embed,
    Split,
}

impl Default for ChaptersMode {
    fn default() -> Self {
        Self::Embed
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum SponsorBlockMode {
    Off,
    Mark,
    Remove,
}

impl Default for SponsorBlockMode {
    fn default() -> Self {
        Self::Off
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "type", content = "value", rename_all = "snake_case")]
pub enum CookiesSource {
    Off,
    Browser(String),
    File(String),
}

impl Default for CookiesSource {
    fn default() -> Self {
        Self::Off
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct DownloadOptions {
    pub style: DownloadStyle,
    /// "best" | "2160" | "1440" | "1080" | "720" | "480" | "360"
    pub quality_preset: String,
    pub fps_cap: Option<u32>,
    /// Video: "mp4" | "mkv" | "webm", Audio: "mp3" | "flac" | "wav" | "m4a" | "opus"
    pub container: String,
    pub codec_profile: CodecProfile,
    /// "320K" | "256K" | "192K" | "128K" | "0" (VBR Best)
    pub audio_bitrate: String,
    pub custom_video_format_id: Option<String>,
    pub custom_audio_format_id: Option<String>,
    pub trim_enabled: bool,
    pub trim_start: Option<String>,
    pub trim_end: Option<String>,
    pub force_keyframes: bool,
    pub subtitles_mode: SubtitlesMode,
    pub subtitles_langs: String,
    pub subtitles_auto: bool,
    pub chapters_mode: ChaptersMode,
    pub sponsorblock_mode: SponsorBlockMode,
    pub sponsorblock_cats: Vec<String>,
    pub embed_thumbnail: bool,
    pub embed_metadata: bool,
    pub cookies_source: CookiesSource,
    pub output_dir: String,
    pub filename_template: String,
    pub rate_limit: Option<String>,
}

pub fn default_output_dir() -> String {
    dirs::download_dir()
        .or_else(dirs::home_dir)
        .unwrap_or_else(|| std::path::PathBuf::from("."))
        .join("YT Studio")
        .to_string_lossy()
        .to_string()
}

impl Default for DownloadOptions {
    fn default() -> Self {
        Self {
            style: DownloadStyle::VideoAudio,
            quality_preset: "1080".to_string(),
            fps_cap: None,
            container: "mp4".to_string(),
            codec_profile: CodecProfile::UniversalH264,
            audio_bitrate: "320K".to_string(),
            custom_video_format_id: None,
            custom_audio_format_id: None,
            trim_enabled: false,
            trim_start: None,
            trim_end: None,
            force_keyframes: false,
            subtitles_mode: SubtitlesMode::Off,
            subtitles_langs: "en".to_string(),
            subtitles_auto: false,
            chapters_mode: ChaptersMode::Embed,
            sponsorblock_mode: SponsorBlockMode::Off,
            sponsorblock_cats: vec!["sponsor".to_string()],
            embed_thumbnail: true,
            embed_metadata: true,
            cookies_source: CookiesSource::Off,
            output_dir: default_output_dir(),
            filename_template: "%(title)s [%(height)sp].%(ext)s".to_string(),
            rate_limit: None,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VideoStreamInfo {
    pub format_id: String,
    pub ext: String,
    pub width: Option<u32>,
    pub height: Option<u32>,
    pub fps: Option<f64>,
    pub vcodec: String,
    pub codec_label: String,
    pub dynamic_range: String,
    pub is_hdr: bool,
    pub has_audio: bool,
    pub tbr: Option<f64>,
    pub filesize: Option<u64>,
    pub format_note: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AudioStreamInfo {
    pub format_id: String,
    pub ext: String,
    pub acodec: String,
    pub codec_label: String,
    pub abr: Option<f64>,
    pub asr: Option<u32>,
    pub audio_channels: Option<u32>,
    pub filesize: Option<u64>,
    pub format_note: String,
    pub language: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChapterInfo {
    pub title: String,
    pub start_time: f64,
    pub end_time: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlaylistEntryInfo {
    pub index: usize,
    pub id: String,
    pub url: String,
    pub title: String,
    pub duration: Option<f64>,
    pub thumbnail: Option<String>,
    pub uploader: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InspectedMedia {
    /// "video" | "playlist"
    pub kind: String,
    pub id: String,
    pub url: String,
    pub title: String,
    pub uploader: String,
    pub duration: Option<f64>,
    pub thumbnail: Option<String>,
    pub upload_date: Option<String>,
    pub view_count: Option<u64>,
    pub is_live: bool,
    pub available_heights: Vec<u32>,
    pub video_streams: Vec<VideoStreamInfo>,
    pub audio_streams: Vec<AudioStreamInfo>,
    pub chapters: Vec<ChapterInfo>,
    pub subtitle_langs: Vec<String>,
    pub entries: Vec<PlaylistEntryInfo>,
}

#[derive(Debug, Clone, PartialEq)]
pub enum ParsedLine {
    Meta {
        title: Option<String>,
        uploader: Option<String>,
    },
    Download {
        percent: f64,
        speed_bps: Option<f64>,
        eta_secs: Option<u64>,
        downloaded_bytes: Option<u64>,
        total_bytes: Option<u64>,
        ext: Option<String>,
    },
    PostProcess {
        status: String,
        postprocessor: String,
    },
    OutputFile(String),
}

fn friendly_vcodec(raw: &str) -> String {
    let low = raw.to_ascii_lowercase();
    if low.starts_with("av01") {
        "AV1".to_string()
    } else if low.starts_with("vp09") || low.starts_with("vp9") {
        "VP9".to_string()
    } else if low.starts_with("avc1") || low.contains("h264") {
        "H.264".to_string()
    } else if low.starts_with("hev1") || low.starts_with("hvc1") {
        "HEVC".to_string()
    } else {
        raw.split('.').next().unwrap_or(raw).to_ascii_uppercase()
    }
}

fn friendly_acodec(raw: &str) -> String {
    let low = raw.to_ascii_lowercase();
    if low.contains("opus") {
        "Opus".to_string()
    } else if low.starts_with("mp4a") || low.contains("aac") {
        "AAC".to_string()
    } else if low.contains("mp3") || low.contains("mp4a.6b") {
        "MP3".to_string()
    } else if low.contains("ec-3") || low.contains("ac-3") {
        "Dolby".to_string()
    } else if low.contains("flac") {
        "FLAC".to_string()
    } else if low.contains("vorbis") {
        "Vorbis".to_string()
    } else {
        raw.split('.').next().unwrap_or(raw).to_ascii_uppercase()
    }
}

pub fn is_soundcloud_url(url: &str) -> bool {
    let low = url.trim().to_ascii_lowercase();
    low.contains("soundcloud.com/")
        || low.contains("on.soundcloud.com/")
        || low.contains("snd.sc/")
}

pub fn is_audio_only_platform(url: &str) -> bool {
    let low = url.trim().to_ascii_lowercase();
    is_soundcloud_url(&low)
        || low.contains(".bandcamp.com/")
        || low.contains("mixcloud.com/")
        || low.contains("audiomack.com/")
}

fn sanitize_template(template: &str, style: DownloadStyle) -> String {
    let trimmed = template.trim();
    let base = if trimmed.is_empty() {
        "%(title)s.%(ext)s"
    } else {
        trimmed
    };
    if style == DownloadStyle::AudioOnly {
        // Avoid "[NAp]" in audio-only filenames when user keeps default video template
        let cleaned = base
            .replace(" [%(height)sp]", "")
            .replace("[%(height)sp]", "")
            .replace(" %(height)sp", "");
        if cleaned.trim().is_empty() {
            "%(title)s.%(ext)s".to_string()
        } else {
            cleaned
        }
    } else {
        base.to_string()
    }
}

fn supports_embedded_thumbnail(style: DownloadStyle, container: &str) -> bool {
    let c = container.to_ascii_lowercase();
    match style {
        DownloadStyle::AudioOnly => matches!(c.as_str(), "mp3" | "m4a" | "flac" | "opus"),
        DownloadStyle::VideoAudio => matches!(c.as_str(), "mp4" | "mkv"),
        DownloadStyle::VideoOnly => matches!(c.as_str(), "mp4" | "mkv"),
    }
}

fn normalize_container(style: DownloadStyle, raw: &str) -> String {
    let low = raw.trim().to_ascii_lowercase();
    match style {
        DownloadStyle::AudioOnly => match low.as_str() {
            "mp3" | "flac" | "wav" | "m4a" | "opus" => low,
            _ => "mp3".to_string(),
        },
        DownloadStyle::VideoAudio | DownloadStyle::VideoOnly => match low.as_str() {
            "mp4" | "mkv" | "webm" => low,
            _ => "mp4".to_string(),
        },
    }
}

fn apply_common_runtime_args(
    args: &mut Vec<String>,
    engine: &ResolvedEnginePaths,
    cookies: &CookiesSource,
) {
    if let Some(ff_dir) = &engine.ffmpeg_dir {
        args.push("--ffmpeg-location".to_string());
        args.push(ff_dir.to_string_lossy().to_string());
    }
    if let Some(deno_path) = &engine.deno {
        args.push("--js-runtimes".to_string());
        args.push(format!("deno:{}", deno_path.to_string_lossy()));
    }
    match cookies {
        CookiesSource::Off => {}
        CookiesSource::Browser(browser) => {
            let b = browser.trim();
            if !b.is_empty() {
                args.push("--cookies-from-browser".to_string());
                args.push(b.to_string());
            }
        }
        CookiesSource::File(path) => {
            let p = path.trim();
            if !p.is_empty() {
                args.push("--cookies".to_string());
                args.push(p.to_string());
            }
        }
    }
}

/// Deterministic, fully unit-tested yt-dlp CLI argument builder.
pub fn build_download_args(
    url: &str,
    opts: &DownloadOptions,
    engine: &ResolvedEnginePaths,
) -> Vec<String> {
    let mut args = vec![
        "--no-simulate".to_string(),
        "--progress".to_string(),
        "--newline".to_string(),
        "--no-colors".to_string(),
        "--continue".to_string(),
        "--no-playlist".to_string(),
        "--progress-template".to_string(),
        "download:YTSTUDIO|%(progress._percent_str)s|%(progress.speed)s|%(progress.eta)s|%(progress.downloaded_bytes)s|%(progress.total_bytes)s|%(progress.total_bytes_estimate)s|%(info.ext)s".to_string(),
        "--progress-template".to_string(),
        "postprocess:YTSTUDIO_PP|%(progress.status)s|%(progress.postprocessor)s".to_string(),
        "--print".to_string(),
        "before_dl:YTSTUDIO_META|%(title)s|%(uploader)s".to_string(),
        "--print".to_string(),
        "after_move:YTSTUDIO_FILE|%(filepath)s".to_string(),
    ];

    #[cfg(target_os = "windows")]
    args.push("--windows-filenames".to_string());

    apply_common_runtime_args(&mut args, engine, &opts.cookies_source);

    // Audio-only platforms (SoundCloud, Bandcamp, Mixcloud, Audiomack): automatically coerce
    // VideoAudio/VideoOnly into AudioOnly so queuing a track never fails looking for video.
    let effective_style = if is_audio_only_platform(url) {
        DownloadStyle::AudioOnly
    } else {
        opts.style
    };
    let container = normalize_container(effective_style, &opts.container);
    let h_filter = match opts.quality_preset.trim() {
        "" | "best" => String::new(),
        digits if digits.chars().all(|c| c.is_ascii_digit()) => format!("[height<={digits}]"),
        _ => String::new(),
    };
    let fps_filter = opts
        .fps_cap
        .filter(|&f| f > 0)
        .map(|f| format!("[fps<={f}]"))
        .unwrap_or_default();

    match effective_style {
        DownloadStyle::VideoAudio => {
            match opts.codec_profile {
                CodecProfile::CustomStream => {
                    let vid = opts
                        .custom_video_format_id
                        .as_deref()
                        .map(str::trim)
                        .filter(|s| !s.is_empty());
                    let aud = opts
                        .custom_audio_format_id
                        .as_deref()
                        .map(str::trim)
                        .filter(|s| !s.is_empty());
                    let selector = match (vid, aud) {
                        (Some(v), Some(a)) => format!("{v}+{a}"),
                        (Some(v), None) => v.to_string(),
                        (None, Some(a)) => format!("bestvideo{h_filter}{fps_filter}+{a}"),
                        (None, None) => {
                            format!("bestvideo{h_filter}{fps_filter}+bestaudio/best{h_filter}{fps_filter}/best")
                        }
                    };
                    args.push("-f".to_string());
                    args.push(selector);
                }
                CodecProfile::UniversalH264 => {
                    if container == "webm" {
                        let selector = format!(
                            "bestvideo{h_filter}{fps_filter}+bestaudio/best{h_filter}{fps_filter}/best"
                        );
                        args.push("-f".to_string());
                        args.push(selector);
                    } else {
                        let selector = format!(
                            "bestvideo{h_filter}{fps_filter}[vcodec^=avc1]+bestaudio[acodec^=mp4a]/bestvideo{h_filter}{fps_filter}[vcodec^=avc1]+bestaudio/bestvideo{h_filter}{fps_filter}+bestaudio/best{h_filter}{fps_filter}/best"
                        );
                        args.push("-f".to_string());
                        args.push(selector);
                        args.push("-S".to_string());
                        args.push("vcodec:h264,acodec:m4a".to_string());
                    }
                }
                CodecProfile::BestModern => {
                    let selector = format!(
                        "bestvideo{h_filter}{fps_filter}+bestaudio/best{h_filter}{fps_filter}/best"
                    );
                    args.push("-f".to_string());
                    args.push(selector);
                }
            }
            args.push("--merge-output-format".to_string());
            args.push(container.clone());
        }
        DownloadStyle::AudioOnly => {
            let selector = if opts.codec_profile == CodecProfile::CustomStream {
                opts.custom_audio_format_id
                    .as_deref()
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .unwrap_or("bestaudio/best")
                    .to_string()
            } else {
                "bestaudio/best".to_string()
            };
            args.push("-f".to_string());
            args.push(selector);
            args.push("-x".to_string());
            args.push("--audio-format".to_string());
            args.push(container.clone());
            args.push("--audio-quality".to_string());
            if container == "flac" || container == "wav" {
                args.push("0".to_string());
            } else {
                let q = opts.audio_bitrate.trim();
                args.push(if q.is_empty() { "0".to_string() } else { q.to_string() });
            }
        }
        DownloadStyle::VideoOnly => {
            let selector = match opts.codec_profile {
                CodecProfile::CustomStream => opts
                    .custom_video_format_id
                    .as_deref()
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .map(str::to_string)
                    .unwrap_or_else(|| format!("bestvideo{h_filter}{fps_filter}/bestvideo")),
                CodecProfile::UniversalH264 => {
                    format!("bestvideo{h_filter}{fps_filter}[vcodec^=avc1]/bestvideo{h_filter}{fps_filter}/bestvideo")
                }
                CodecProfile::BestModern => {
                    format!("bestvideo{h_filter}{fps_filter}/bestvideo")
                }
            };
            args.push("-f".to_string());
            args.push(selector);
            args.push("--remux-video".to_string());
            args.push(container.clone());
        }
    }

    // Clip / Time-Range Trim
    if opts.trim_enabled {
        let start = opts
            .trim_start
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or("00:00:00");
        let end = opts
            .trim_end
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or("inf");
        args.push("--download-sections".to_string());
        args.push(format!("*{start}-{end}"));
        if opts.force_keyframes {
            args.push("--force-keyframes-at-cuts".to_string());
        }
    }

    // Subtitles
    let sub_langs = {
        let s = opts.subtitles_langs.trim();
        if s.is_empty() { "en" } else { s }
    };
    match opts.subtitles_mode {
        SubtitlesMode::Off => {}
        SubtitlesMode::Embed => {
            if effective_style != DownloadStyle::AudioOnly {
                args.push("--write-subs".to_string());
                args.push("--embed-subs".to_string());
                args.push("--sub-langs".to_string());
                args.push(sub_langs.to_string());
                if opts.subtitles_auto {
                    args.push("--write-auto-subs".to_string());
                }
            }
        }
        SubtitlesMode::SaveSrt => {
            args.push("--write-subs".to_string());
            args.push("--convert-subs".to_string());
            args.push("srt".to_string());
            args.push("--sub-langs".to_string());
            args.push(sub_langs.to_string());
            if opts.subtitles_auto {
                args.push("--write-auto-subs".to_string());
            }
        }
        SubtitlesMode::SaveVtt => {
            args.push("--write-subs".to_string());
            args.push("--convert-subs".to_string());
            args.push("vtt".to_string());
            args.push("--sub-langs".to_string());
            args.push(sub_langs.to_string());
            if opts.subtitles_auto {
                args.push("--write-auto-subs".to_string());
            }
        }
    }

    // Chapters
    match opts.chapters_mode {
        ChaptersMode::Off => {}
        ChaptersMode::Embed => args.push("--embed-chapters".to_string()),
        ChaptersMode::Split => args.push("--split-chapters".to_string()),
    }

    // SponsorBlock
    if !opts.sponsorblock_cats.is_empty() {
        let cats = opts.sponsorblock_cats.join(",");
        match opts.sponsorblock_mode {
            SponsorBlockMode::Off => {}
            SponsorBlockMode::Mark => {
                args.push("--sponsorblock-mark".to_string());
                args.push(cats);
            }
            SponsorBlockMode::Remove => {
                args.push("--sponsorblock-remove".to_string());
                args.push(cats);
            }
        }
    }

    // Metadata & Cover Art
    if opts.embed_metadata {
        args.push("--embed-metadata".to_string());
    }
    if opts.embed_thumbnail && supports_embedded_thumbnail(effective_style, &container) {
        args.push("--embed-thumbnail".to_string());
    }

    // Rate Limit
    if let Some(rl) = opts.rate_limit.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        args.push("-r".to_string());
        args.push(rl.to_string());
    }

    // Output directory & filename template
    let out_dir = if opts.output_dir.trim().is_empty() {
        default_output_dir()
    } else {
        opts.output_dir.trim().to_string()
    };
    args.push("-P".to_string());
    args.push(out_dir);
    args.push("-o".to_string());
    args.push(sanitize_template(&opts.filename_template, effective_style));

    // Guard against URLs starting with '-'
    args.push("--".to_string());
    args.push(url.trim().to_string());
    args
}

fn parse_opt_f64(raw: &str) -> Option<f64> {
    let s = raw.trim().trim_end_matches('%').trim();
    if s.is_empty() || s.eq_ignore_ascii_case("na") || s.eq_ignore_ascii_case("none") {
        return None;
    }
    s.parse::<f64>().ok().filter(|v| v.is_finite())
}

fn parse_opt_u64(raw: &str) -> Option<u64> {
    parse_opt_f64(raw).map(|v| v.max(0.0).round() as u64)
}

/// Parses our custom structured yt-dlp progress/postprocess/output stdout lines.
pub fn parse_progress_line(line: &str) -> Option<ParsedLine> {
    let trimmed = line.trim();
    if let Some(rest) = trimmed.strip_prefix("YTSTUDIO|") {
        let parts: Vec<&str> = rest.split('|').collect();
        if parts.len() >= 6 {
            let percent = parse_opt_f64(parts[0]).unwrap_or(0.0).clamp(0.0, 100.0);
            let speed_bps = parse_opt_f64(parts[1]);
            let eta_secs = parse_opt_u64(parts[2]);
            let downloaded_bytes = parse_opt_u64(parts[3]);
            let total_bytes = parse_opt_u64(parts[4]).or_else(|| parse_opt_u64(parts[5]));
            let ext = parts
                .get(6)
                .map(|s| s.trim())
                .filter(|s| !s.is_empty() && !s.eq_ignore_ascii_case("na"))
                .map(str::to_string);
            return Some(ParsedLine::Download {
                percent,
                speed_bps,
                eta_secs,
                downloaded_bytes,
                total_bytes,
                ext,
            });
        }
    } else if let Some(rest) = trimmed.strip_prefix("YTSTUDIO_PP|") {
        let mut parts = rest.splitn(2, '|');
        let status = parts.next().unwrap_or("").trim().to_string();
        let postprocessor = parts.next().unwrap_or("").trim().to_string();
        return Some(ParsedLine::PostProcess {
            status,
            postprocessor,
        });
    } else if let Some(rest) = trimmed.strip_prefix("YTSTUDIO_META|") {
        let mut parts = rest.splitn(2, '|');
        let clean = |s: Option<&str>| {
            s.map(str::trim)
                .filter(|v| !v.is_empty() && !v.eq_ignore_ascii_case("na") && !v.eq_ignore_ascii_case("none"))
                .map(str::to_string)
        };
        let title = clean(parts.next());
        let uploader = clean(parts.next());
        if title.is_some() || uploader.is_some() {
            return Some(ParsedLine::Meta { title, uploader });
        }
    } else if let Some(rest) = trimmed.strip_prefix("YTSTUDIO_FILE|") {
        let path = rest.trim();
        if !path.is_empty() && !path.eq_ignore_ascii_case("na") {
            return Some(ParsedLine::OutputFile(path.to_string()));
        }
    }
    None
}

fn best_thumbnail(val: &serde_json::Value) -> Option<String> {
    if let Some(s) = val.get("thumbnail").and_then(|v| v.as_str()) {
        if !s.is_empty() {
            return Some(s.to_string());
        }
    }
    if let Some(arr) = val.get("thumbnails").and_then(|v| v.as_array()) {
        // Pick the last (typically highest-res) non-empty URL
        for item in arr.iter().rev() {
            if let Some(u) = item.get("url").and_then(|v| v.as_str()) {
                if !u.is_empty() {
                    return Some(u.to_string());
                }
            }
        }
    }
    None
}

pub async fn inspect_url(
    url: &str,
    cookies: &CookiesSource,
    engine: &ResolvedEnginePaths,
) -> Result<InspectedMedia, String> {
    let trimmed = url.trim();
    if trimmed.is_empty() {
        return Err("Please enter a media URL to inspect.".to_string());
    }

    let mut args = vec![
        "--dump-single-json".to_string(),
        "--flat-playlist".to_string(),
        "--no-warnings".to_string(),
        "--no-colors".to_string(),
    ];
    apply_common_runtime_args(&mut args, engine, cookies);
    args.push("--".to_string());
    args.push(trimmed.to_string());

    let mut cmd = tokio::process::Command::new(&engine.yt_dlp);
    cmd.args(&args)
        .stdout(std::process::Stdio::piped())
        .stderr(std::process::Stdio::piped())
        .stdin(std::process::Stdio::null());
    #[cfg(target_os = "windows")]
    cmd.creation_flags(CREATE_NO_WINDOW);

    let out = tokio::time::timeout(Duration::from_secs(45), cmd.output())
        .await
        .map_err(|_| "Timed out while inspecting URL (45s).".to_string())?
        .map_err(|e| format!("Failed launching yt-dlp: {e}"))?;

    if !out.status.success() {
        let stderr = String::from_utf8_lossy(&out.stderr).trim().to_string();
        return Err(if stderr.is_empty() {
            "yt-dlp could not inspect this URL.".to_string()
        } else {
            stderr
        });
    }

    let root: serde_json::Value = serde_json::from_slice(&out.stdout)
        .map_err(|e| format!("Failed parsing yt-dlp metadata JSON: {e}"))?;

    let is_playlist = root.get("_type").and_then(|v| v.as_str()) == Some("playlist")
        || root
            .get("entries")
            .and_then(|v| v.as_array())
            .map(|a| !a.is_empty())
            .unwrap_or(false);

    if is_playlist {
        let root_extractor = root
            .get("extractor_key")
            .or_else(|| root.get("extractor"))
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .to_ascii_lowercase();
        let is_yt_root = root_extractor.contains("youtube") || trimmed.contains("youtu");

        let mut entries = Vec::new();
        if let Some(arr) = root.get("entries").and_then(|v| v.as_array()) {
            for (i, item) in arr.iter().enumerate() {
                let eid = item
                    .get("id")
                    .and_then(|v| v.as_str())
                    .unwrap_or("")
                    .to_string();
                let raw_url = item
                    .get("url")
                    .or_else(|| item.get("webpage_url"))
                    .and_then(|v| v.as_str())
                    .unwrap_or("");
                let full_url = if raw_url.starts_with("http://") || raw_url.starts_with("https://")
                {
                    raw_url.to_string()
                } else if is_yt_root && !eid.is_empty() {
                    format!("https://www.youtube.com/watch?v={eid}")
                } else {
                    continue;
                };
                let title = item
                    .get("title")
                    .and_then(|v| v.as_str())
                    .unwrap_or("Untitled Media")
                    .to_string();
                entries.push(PlaylistEntryInfo {
                    index: i + 1,
                    id: eid,
                    url: full_url,
                    title,
                    duration: item.get("duration").and_then(|v| v.as_f64()),
                    thumbnail: best_thumbnail(item),
                    uploader: item
                        .get("uploader")
                        .or_else(|| item.get("channel"))
                        .and_then(|v| v.as_str())
                        .map(str::to_string),
                });
            }
        }
        return Ok(InspectedMedia {
            kind: "playlist".to_string(),
            id: root
                .get("id")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_string(),
            url: root
                .get("webpage_url")
                .and_then(|v| v.as_str())
                .unwrap_or(trimmed)
                .to_string(),
            title: root
                .get("title")
                .and_then(|v| v.as_str())
                .unwrap_or("Playlist")
                .to_string(),
            uploader: root
                .get("uploader")
                .or_else(|| item_channel_fallback(&root))
                .and_then(|v| v.as_str())
                .unwrap_or("Web Media")
                .to_string(),
            duration: None,
            thumbnail: best_thumbnail(&root)
                .or_else(|| entries.first().and_then(|e| e.thumbnail.clone())),
            upload_date: None,
            view_count: None,
            is_live: false,
            available_heights: Vec::new(),
            video_streams: Vec::new(),
            audio_streams: Vec::new(),
            chapters: Vec::new(),
            subtitle_langs: Vec::new(),
            entries,
        });
    }

    let duration = root.get("duration").and_then(|v| v.as_f64());
    let mut video_streams = Vec::new();
    let mut audio_streams = Vec::new();
    let mut heights_set = BTreeSet::new();

    if let Some(formats) = root.get("formats").and_then(|v| v.as_array()) {
        for f in formats {
            let format_id = match f.get("format_id").and_then(|v| v.as_str()) {
                Some(s) if !s.is_empty() => s.to_string(),
                _ => continue,
            };
            let ext = f
                .get("ext")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_string();
            if ext.eq_ignore_ascii_case("mhtml") {
                continue;
            }
            let vcodec = f
                .get("vcodec")
                .and_then(|v| v.as_str())
                .unwrap_or("none")
                .to_string();
            let acodec = f
                .get("acodec")
                .and_then(|v| v.as_str())
                .unwrap_or("none")
                .to_string();
            let has_video = !vcodec.is_empty() && vcodec != "none";
            let ext_is_audio = matches!(
                ext.to_ascii_lowercase().as_str(),
                "mp3" | "opus" | "m4a" | "aac" | "ogg" | "flac" | "wav"
            );
            let has_audio = (!acodec.is_empty() && acodec != "none") || (!has_video && ext_is_audio);
            if !has_video && !has_audio {
                continue;
            }

            let tbr = f.get("tbr").and_then(|v| v.as_f64());
            let abr = f.get("abr").and_then(|v| v.as_f64()).or(tbr);
            let raw_size = f
                .get("filesize")
                .and_then(|v| v.as_u64())
                .or_else(|| f.get("filesize_approx").and_then(|v| v.as_u64()))
                .or_else(|| match (tbr, duration) {
                    (Some(kbps), Some(secs)) if kbps > 0.0 && secs > 0.0 => {
                        Some(((kbps * 1000.0 / 8.0) * secs) as u64)
                    }
                    _ => None,
                });
            let format_note = f
                .get("format_note")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_string();

            if has_video {
                let width = f.get("width").and_then(|v| v.as_u64()).map(|n| n as u32);
                let height = f.get("height").and_then(|v| v.as_u64()).map(|n| n as u32);
                if let Some(h) = height {
                    if h >= 144 {
                        heights_set.insert(h);
                    }
                }
                let fps = f.get("fps").and_then(|v| v.as_f64());
                let dynamic_range = f
                    .get("dynamic_range")
                    .and_then(|v| v.as_str())
                    .unwrap_or("SDR")
                    .to_string();
                let is_hdr = !dynamic_range.eq_ignore_ascii_case("sdr")
                    || vcodec.to_ascii_lowercase().starts_with("vp09.02");
                video_streams.push(VideoStreamInfo {
                    format_id,
                    ext,
                    width,
                    height,
                    fps,
                    codec_label: friendly_vcodec(&vcodec),
                    vcodec,
                    dynamic_range,
                    is_hdr,
                    has_audio,
                    tbr,
                    filesize: raw_size,
                    format_note,
                });
            } else if has_audio {
                let asr = f.get("asr").and_then(|v| v.as_u64()).map(|n| n as u32);
                let audio_channels = f
                    .get("audio_channels")
                    .and_then(|v| v.as_u64())
                    .map(|n| n as u32);
                let language = f
                    .get("language")
                    .and_then(|v| v.as_str())
                    .map(str::to_string);
                let effective_acodec = if acodec.is_empty() || acodec == "none" {
                    ext.clone()
                } else {
                    acodec
                };
                audio_streams.push(AudioStreamInfo {
                    format_id,
                    ext,
                    codec_label: friendly_acodec(&effective_acodec),
                    acodec: effective_acodec,
                    abr,
                    asr,
                    audio_channels,
                    filesize: raw_size,
                    format_note,
                    language,
                });
            }
        }
    }

    // Sort video streams: highest height -> highest fps -> highest bitrate
    video_streams.sort_by(|a, b| {
        b.height
            .unwrap_or(0)
            .cmp(&a.height.unwrap_or(0))
            .then_with(|| {
                b.fps
                    .unwrap_or(0.0)
                    .partial_cmp(&a.fps.unwrap_or(0.0))
                    .unwrap_or(std::cmp::Ordering::Equal)
            })
            .then_with(|| {
                b.tbr
                    .unwrap_or(0.0)
                    .partial_cmp(&a.tbr.unwrap_or(0.0))
                    .unwrap_or(std::cmp::Ordering::Equal)
            })
    });

    // Sort audio streams: highest bitrate -> channels
    audio_streams.sort_by(|a, b| {
        b.abr
            .unwrap_or(0.0)
            .partial_cmp(&a.abr.unwrap_or(0.0))
            .unwrap_or(std::cmp::Ordering::Equal)
            .then_with(|| {
                b.audio_channels
                    .unwrap_or(0)
                    .cmp(&a.audio_channels.unwrap_or(0))
            })
    });

    let mut chapters = Vec::new();
    if let Some(arr) = root.get("chapters").and_then(|v| v.as_array()) {
        for ch in arr {
            if let (Some(st), Some(en)) = (
                ch.get("start_time").and_then(|v| v.as_f64()),
                ch.get("end_time").and_then(|v| v.as_f64()),
            ) {
                chapters.push(ChapterInfo {
                    title: ch
                        .get("title")
                        .and_then(|v| v.as_str())
                        .unwrap_or("Chapter")
                        .to_string(),
                    start_time: st,
                    end_time: en,
                });
            }
        }
    }

    let mut sub_langs = BTreeSet::new();
    if let Some(obj) = root.get("subtitles").and_then(|v| v.as_object()) {
        for k in obj.keys() {
            if k != "live_chat" {
                sub_langs.insert(k.clone());
            }
        }
    }

    let mut available_heights: Vec<u32> = heights_set.into_iter().collect();
    available_heights.sort_by(|a, b| b.cmp(a));

    Ok(InspectedMedia {
        kind: "video".to_string(),
        id: root
            .get("id")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .to_string(),
        url: root
            .get("webpage_url")
            .and_then(|v| v.as_str())
            .unwrap_or(trimmed)
            .to_string(),
        title: root
            .get("title")
            .and_then(|v| v.as_str())
            .unwrap_or("Untitled Media")
            .to_string(),
        uploader: root
            .get("uploader")
            .or_else(|| item_channel_fallback(&root))
            .and_then(|v| v.as_str())
            .unwrap_or("Web Media")
            .to_string(),
        duration,
        thumbnail: best_thumbnail(&root),
        upload_date: root
            .get("upload_date")
            .and_then(|v| v.as_str())
            .map(str::to_string),
        view_count: root.get("view_count").and_then(|v| v.as_u64()),
        is_live: root
            .get("is_live")
            .and_then(|v| v.as_bool())
            .unwrap_or(false),
        available_heights,
        video_streams,
        audio_streams,
        chapters,
        subtitle_langs: sub_langs.into_iter().collect(),
        entries: Vec::new(),
    })
}

fn item_channel_fallback(val: &serde_json::Value) -> Option<&serde_json::Value> {
    val.get("channel")
        .or_else(|| val.get("uploader_id"))
        .or_else(|| val.get("extractor_key"))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;

    fn mock_engine() -> ResolvedEnginePaths {
        ResolvedEnginePaths {
            yt_dlp: PathBuf::from("/bin/yt-dlp"),
            ffmpeg_dir: Some(PathBuf::from("/bin")),
            deno: Some(PathBuf::from("/bin/deno")),
        }
    }

    #[test]
    fn builds_video_audio_h264_mp4_args() {
        let mut opts = DownloadOptions::default();
        opts.style = DownloadStyle::VideoAudio;
        opts.quality_preset = "1080".to_string();
        opts.fps_cap = Some(60);
        opts.container = "mp4".to_string();
        opts.codec_profile = CodecProfile::UniversalH264;
        opts.output_dir = "/tmp/dl".to_string();

        let args = build_download_args("https://youtu.be/dQw4w9WgXcQ", &opts, &mock_engine());
        let f_idx = args.iter().position(|a| a == "-f").unwrap();
        assert!(args[f_idx + 1].contains("[height<=1080][fps<=60][vcodec^=avc1]"));
        assert!(args.contains(&"--merge-output-format".to_string()));
        assert!(args.contains(&"mp4".to_string()));
        assert!(args.contains(&"--embed-thumbnail".to_string()));
        assert!(args.contains(&"--js-runtimes".to_string()));
        assert_eq!(args.last().unwrap(), "https://youtu.be/dQw4w9WgXcQ");
    }

    #[test]
    fn builds_audio_only_wav_without_embed_thumbnail() {
        let mut opts = DownloadOptions::default();
        opts.style = DownloadStyle::AudioOnly;
        opts.container = "wav".to_string();
        opts.audio_bitrate = "320K".to_string();
        opts.embed_thumbnail = true;
        opts.embed_metadata = true;
        opts.filename_template = "%(title)s [%(height)sp].%(ext)s".to_string();

        let args = build_download_args("https://youtu.be/abc", &opts, &mock_engine());
        assert!(args.contains(&"-x".to_string()));
        let fmt_idx = args.iter().position(|a| a == "--audio-format").unwrap();
        assert_eq!(args[fmt_idx + 1], "wav");
        let q_idx = args.iter().position(|a| a == "--audio-quality").unwrap();
        assert_eq!(args[q_idx + 1], "0");
        // WAV must NOT receive --embed-thumbnail
        assert!(!args.contains(&"--embed-thumbnail".to_string()));
        // Template must strip [%(height)sp] for audio-only
        let o_idx = args.iter().position(|a| a == "-o").unwrap();
        assert_eq!(args[o_idx + 1], "%(title)s.%(ext)s");
    }

    #[test]
    fn builds_audio_only_mp3_with_cover_art_and_bitrate() {
        let mut opts = DownloadOptions::default();
        opts.style = DownloadStyle::AudioOnly;
        opts.container = "mp3".to_string();
        opts.audio_bitrate = "320K".to_string();
        opts.embed_thumbnail = true;

        let args = build_download_args("https://youtu.be/abc", &opts, &mock_engine());
        let q_idx = args.iter().position(|a| a == "--audio-quality").unwrap();
        assert_eq!(args[q_idx + 1], "320K");
        assert!(args.contains(&"--embed-thumbnail".to_string()));
    }

    #[test]
    fn builds_custom_stream_trim_extras_and_cookies() {
        let mut opts = DownloadOptions::default();
        opts.style = DownloadStyle::VideoAudio;
        opts.codec_profile = CodecProfile::CustomStream;
        opts.custom_video_format_id = Some("401".to_string());
        opts.custom_audio_format_id = Some("251".to_string());
        opts.container = "mkv".to_string();
        opts.trim_enabled = true;
        opts.trim_start = Some("00:01:10".to_string());
        opts.trim_end = Some("00:02:30".to_string());
        opts.force_keyframes = true;
        opts.subtitles_mode = SubtitlesMode::Embed;
        opts.subtitles_langs = "en,ja".to_string();
        opts.subtitles_auto = true;
        opts.sponsorblock_mode = SponsorBlockMode::Remove;
        opts.sponsorblock_cats = vec!["sponsor".to_string(), "intro".to_string()];
        opts.cookies_source = CookiesSource::Browser("chrome".to_string());
        opts.rate_limit = Some("15M".to_string());

        let args = build_download_args("https://youtu.be/xyz", &opts, &mock_engine());
        let f_idx = args.iter().position(|a| a == "-f").unwrap();
        assert_eq!(args[f_idx + 1], "401+251");
        assert!(args.contains(&"--download-sections".to_string()));
        assert!(args.contains(&"*00:01:10-00:02:30".to_string()));
        assert!(args.contains(&"--force-keyframes-at-cuts".to_string()));
        assert!(args.contains(&"--embed-subs".to_string()));
        assert!(args.contains(&"--write-auto-subs".to_string()));
        assert!(args.contains(&"--sponsorblock-remove".to_string()));
        assert!(args.contains(&"sponsor,intro".to_string()));
        assert!(args.contains(&"--cookies-from-browser".to_string()));
        assert!(args.contains(&"chrome".to_string()));
        assert!(args.contains(&"-r".to_string()));
        assert!(args.contains(&"15M".to_string()));
    }

    #[test]
    fn coerces_soundcloud_url_to_audio_only_mp3() {
        let mut opts = DownloadOptions::default();
        opts.style = DownloadStyle::VideoAudio;
        opts.container = "mp4".to_string();
        opts.audio_bitrate = "320K".to_string();
        opts.embed_thumbnail = true;
        opts.embed_metadata = true;

        let args = build_download_args("https://soundcloud.com/artist/track-name", &opts, &mock_engine());
        assert!(args.contains(&"-x".to_string()));
        let fmt_idx = args.iter().position(|a| a == "--audio-format").unwrap();
        assert_eq!(args[fmt_idx + 1], "mp3");
        assert!(args.contains(&"--embed-thumbnail".to_string()));
        let o_idx = args.iter().position(|a| a == "-o").unwrap();
        assert_eq!(args[o_idx + 1], "%(title)s.%(ext)s");
        assert!(!args.iter().any(|a| a.contains("bestvideo")));
    }

    #[test]
    fn parses_structured_progress_and_output_lines() {
        let dl = parse_progress_line("YTSTUDIO| 42.7%|12582912.5|9|52428800|NA|122683392|mp4");
        assert_eq!(
            dl,
            Some(ParsedLine::Download {
                percent: 42.7,
                speed_bps: Some(12582912.5),
                eta_secs: Some(9),
                downloaded_bytes: Some(52428800),
                total_bytes: Some(122683392),
                ext: Some("mp4".to_string()),
            })
        );

        let pp = parse_progress_line("YTSTUDIO_PP|started|Merger");
        assert_eq!(
            pp,
            Some(ParsedLine::PostProcess {
                status: "started".to_string(),
                postprocessor: "Merger".to_string(),
            })
        );

        let f = parse_progress_line("YTSTUDIO_FILE|C:\\Users\\jon\\Downloads\\YT Studio\\My Video [1080p].mp4");
        assert_eq!(
            f,
            Some(ParsedLine::OutputFile(
                "C:\\Users\\jon\\Downloads\\YT Studio\\My Video [1080p].mp4".to_string()
            ))
        );

        let m = parse_progress_line("YTSTUDIO_META|Test Track|Test Artist");
        assert_eq!(
            m,
            Some(ParsedLine::Meta {
                title: Some("Test Track".to_string()),
                uploader: Some("Test Artist".to_string()),
            })
        );
    }

    #[test]
    fn coerces_bandcamp_to_audio_only_and_skips_embed_subs() {
        let mut opts = DownloadOptions::default();
        opts.style = DownloadStyle::VideoAudio;
        opts.container = "mp4".to_string();
        opts.subtitles_mode = SubtitlesMode::Embed;

        let args = build_download_args("https://artist.bandcamp.com/track/demo", &opts, &mock_engine());
        assert!(args.contains(&"-x".to_string()));
        assert!(!args.contains(&"--embed-subs".to_string()));
    }

    #[test]
    fn webm_container_does_not_force_h264_sort() {
        let mut opts = DownloadOptions::default();
        opts.style = DownloadStyle::VideoAudio;
        opts.container = "webm".to_string();
        opts.codec_profile = CodecProfile::UniversalH264;

        let args = build_download_args("https://www.tiktok.com/@user/video/12345", &opts, &mock_engine());
        assert!(!args.contains(&"-S".to_string()));
        assert!(args.contains(&"webm".to_string()));
    }
}
