# YT Studio

A lightweight, frameless, cross-platform (**Windows & macOS**) YouTube media downloader built with **Tauri v2**, styled in the Stealth Obsidian studio console aesthetic.

## Features

- **Flexible Download Styles & Quality**
  - **Video + Audio** (`MP4` / `MKV` / `WebM`) with resolution caps (`Best`, `4K 2160p`, `2K 1440p`, `1080p`, `720p`, `480p`, `360p`), FPS caps (`Any` / `60` / `30`), and codec profile toggle (`H.264 Universal` vs `Best AV1 · VP9`).
  - **Audio Only** (`MP3` / `FLAC` / `WAV` / `M4A` / `Opus`) with bitrate presets (`320k`–`128k` / `VBR` / `Lossless`), metadata tags, and cover art embedding.
  - **Video Only** (muted clean video stream for editing).
  - **Exact Stream Picker** powered by `yt-dlp` inspection to hand-pick individual video and audio `format_id` streams (HDR, codec, bitrate, filesize).
- **Clip / Time-Range Trimmer:** Dual-handle visual scrubber with chapter snap chips, `HH:MM:SS` start/end inputs, and fast vs frame-accurate cut toggle.
- **Playlists & Batch Queue:** Inspect playlists with item checkboxes & range selection (`1-10`), paste multi-line URL batches, run 1–4 concurrent downloads, and pause/resume/cancel/retry with live throughput graphing.
- **Extras & Auth:** Subtitles (Embed / `.SRT` / `.VTT` + auto-captions), Chapters (Embed / Split), SponsorBlock (Mark / Cut by category), and browser cookies / `cookies.txt` support.
- **Auto-Managed Engine:** Checks `PATH` first and offers one-click in-app installation/updates for `yt-dlp`, `ffmpeg`/`ffprobe`, and `deno` into app data—no manual PATH setup required.
- **Dual Window Modes + System Tray:** Full Studio Console + collapsible always-on-top **Compact Floating Drop-Pod** (`C` hotkey) + custom floating System Tray menu + 9 Studio Themes.

## Building from Source

Requires Rust (`cargo`) and Tauri CLI v2 (`cargo install tauri-cli --version "^2.0"`).

```powershell
# Run in development mode
cargo tauri dev

# Build standalone portable binary (no installer)
cargo tauri build --no-bundle

# Build Windows installer
.\build-windows.ps1
```

## First-Launch Note for macOS

Because GitHub Actions builds are not Apple-notarized, run this once after dragging **YT Studio.app** into `/Applications` (subsequent in-app updates clear quarantine automatically):

```bash
xattr -dr com.apple.quarantine "/Applications/YT Studio.app"
```

## License

MIT
