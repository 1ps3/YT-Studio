// Capture View: URL / Batch Intake, Inspected Video & Playlist Preview,
// Download Style & Quality Matrix, Exact Stream Picker, Clip Trimmer, and Extras

import { formatBytes, formatDuration, extractUrls, detectPlatform } from "../store.js";
import { renderClipSlider, formatTimestamp, parseTimestamp } from "../components/clip-slider.js";

const QUICK_PRESETS = [
  {
    id: "4k_master",
    label: "4K MASTER",
    patch: { style: "video_audio", qualityPreset: "2160", container: "mkv", codecProfile: "best_modern", fpsCap: null },
  },
  {
    id: "1080_mp4",
    label: "1080P MP4",
    patch: { style: "video_audio", qualityPreset: "1080", container: "mp4", codecProfile: "universal_h264", fpsCap: null },
  },
  {
    id: "social_clip",
    label: "SOCIAL / CLIPS",
    patch: { style: "video_audio", qualityPreset: "best", container: "mp4", codecProfile: "universal_h264", fpsCap: null },
  },
  {
    id: "mp3_320",
    label: "MP3 320K",
    patch: { style: "audio_only", container: "mp3", audioBitrate: "320K", codecProfile: "universal_h264" },
  },
  {
    id: "flac_lossless",
    label: "FLAC LOSSLESS",
    patch: { style: "audio_only", container: "flac", audioBitrate: "0", codecProfile: "universal_h264" },
  },
];

const SUPPORTED_PLATFORMS = [
  "YouTube",
  "Spotify",
  "Apple Music",
  "SoundCloud",
  "Bandcamp",
  "TikTok",
  "Instagram",
  "X / Twitter",
  "Twitch",
  "Reddit",
  "Vimeo",
  "Bilibili",
  "+1,000 sites",
];

const VIDEO_QUALITIES = [
  { id: "best", label: "BEST", sub: "Max Source" },
  { id: "2160", label: "4K", sub: "2160p" },
  { id: "1440", label: "2K", sub: "1440p" },
  { id: "1080", label: "1080p", sub: "Full HD" },
  { id: "720", label: "720p", sub: "HD" },
  { id: "480", label: "480p", sub: "SD" },
  { id: "360", label: "360p", sub: "Compact" },
];

const AUDIO_FORMATS = [
  { id: "mp3", label: "MP3", sub: "Universal" },
  { id: "flac", label: "FLAC", sub: "Lossless" },
  { id: "wav", label: "WAV", sub: "Uncompressed" },
  { id: "m4a", label: "M4A", sub: "Apple / AAC" },
  { id: "opus", label: "OPUS", sub: "Transparent" },
];

const AUDIO_BITRATES = [
  { id: "320K", label: "320 kbps" },
  { id: "256K", label: "256 kbps" },
  { id: "192K", label: "192 kbps" },
  { id: "128K", label: "128 kbps" },
  { id: "0", label: "Best VBR" },
];

const SPONSORBLOCK_CATS = [
  { id: "sponsor", label: "SPONSOR" },
  { id: "intro", label: "INTRO" },
  { id: "outro", label: "OUTRO" },
  { id: "selfpromo", label: "SELF-PROMO" },
  { id: "interaction", label: "REMINDER" },
  { id: "music_offtopic", label: "NON-MUSIC" },
];

const BROWSER_CHOICES = [
  { id: "off", label: "Off (Public)" },
  { id: "browser:chrome", label: "Chrome" },
  { id: "browser:edge", label: "Microsoft Edge" },
  { id: "browser:firefox", label: "Firefox" },
  { id: "browser:brave", label: "Brave" },
  { id: "browser:opera", label: "Opera" },
  { id: "browser:safari", label: "Safari" },
  { id: "file", label: "Custom cookies.txt..." },
];

function esc(s) {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function estimateSizeForHeight(inspected, heightId, style) {
  if (!inspected || inspected.kind !== "video") return null;
  const targetH = heightId === "best" ? 99999 : Number(heightId);
  const vMatch = (inspected.videoStreams || []).find((s) => (s.height || 0) <= targetH);
  const aMatch = (inspected.audioStreams || [])[0];
  if (!vMatch?.filesize) return null;
  const total = vMatch.filesize + (style === "video_only" ? 0 : aMatch?.filesize || 0);
  return total > 0 ? formatBytes(total) : null;
}

export function createCaptureView(container, store, actions) {
  let qualityMode = "presets"; // "presets" | "streams"
  let rangeText = "";

  container.innerHTML = `
    <div id="capEngineBanner"></div>

    <div class="studio-card" id="capIntakeCard">
      <div class="card-head">
        <span class="card-title">MEDIA CAPTURE · SINGLE · PLAYLIST · BATCH</span>
        <span class="micro-label cap-url-hint" id="capUrlHint">CTRL+V ANYWHERE · ONE URL PER LINE FOR BATCH</span>
      </div>
      <div class="url-intake-row">
        <textarea id="capUrlInput" class="studio-textarea" rows="1" placeholder="Paste a URL — video, track, album, or playlist..."></textarea>
        <button type="button" class="action-btn" id="btnCapPaste" title="Paste URL from Clipboard (or press Ctrl+V anywhere)">PASTE</button>
        <button type="button" class="action-btn" id="btnCapInspect" title="Fetch Media Info &amp; Exact Streams">INSPECT</button>
        <button type="button" class="action-btn primary" id="btnCapQuickAdd" title="Add directly to Queue using Output Deck settings">QUICK ADD</button>
      </div>
      <div id="capInspectArea"></div>
    </div>

    <div class="studio-card accent-glow" id="capStyleCard"></div>

    <div class="studio-card" id="capTrimCard"></div>

    <div class="studio-card" id="capExtrasCard"></div>
  `;

  const bannerEl = container.querySelector("#capEngineBanner");
  const urlInput = container.querySelector("#capUrlInput");
  const urlHint = container.querySelector("#capUrlHint");
  const btnPaste = container.querySelector("#btnCapPaste");
  const btnInspect = container.querySelector("#btnCapInspect");
  const btnQuickAdd = container.querySelector("#btnCapQuickAdd");
  const inspectArea = container.querySelector("#capInspectArea");
  const styleCard = container.querySelector("#capStyleCard");
  const trimCard = container.querySelector("#capTrimCard");
  const extrasCard = container.querySelector("#capExtrasCard");

  function syncTextareaHeight() {
    const val = urlInput.value;
    if (!val) {
      urlInput.rows = 1;
      urlInput.style.height = "38px";
      urlInput.style.overflowY = "hidden";
    } else {
      const lines = Math.max(1, Math.min(5, (val.match(/\n/g) || []).length + 1));
      urlInput.rows = lines;
      urlInput.style.height = "auto";
      const nextH = Math.min(112, Math.max(38, urlInput.scrollHeight));
      urlInput.style.height = `${nextH}px`;
      urlInput.style.overflowY = urlInput.scrollHeight > 112 ? "auto" : "hidden";
    }
    const urls = extractUrls(val);
    if (urls.length > 1) {
      urlHint.textContent = `${urls.length} URLS DETECTED · BATCH MODE`;
      btnQuickAdd.textContent = `QUEUE ${urls.length} URLS`;
    } else if (urls.length === 1) {
      const plat = detectPlatform(urls[0]);
      urlHint.textContent = plat?.hint || "READY TO INSPECT OR QUICK ADD";
      btnQuickAdd.textContent = "QUICK ADD";
    } else {
      urlHint.textContent = "CTRL+V ANYWHERE · ONE URL PER LINE FOR BATCH";
      btnQuickAdd.textContent = "QUICK ADD";
    }
  }

  urlInput.addEventListener("input", () => {
    store.setUrlInput(urlInput.value);
    syncTextareaHeight();
    renderInspectArea();
  });

  btnPaste.addEventListener("click", async () => {
    const txt = await actions.readClipboard();
    if (!txt) {
      actions.toast("Clipboard is empty", true);
      return;
    }
    const incoming = txt.trim();
    const existing = urlInput.value.trim();
    const incomingUrls = extractUrls(incoming);
    const existingUrls = extractUrls(existing);
    // If user already has URL(s) in the box and pastes a different URL, append on a new line for easy batch building
    if (existingUrls.length > 0 && incomingUrls.length > 0 && !incomingUrls.every((u) => existingUrls.includes(u))) {
      urlInput.value = `${existing}\n${incoming}`;
    } else {
      urlInput.value = incoming;
    }
    store.setUrlInput(urlInput.value);
    syncTextareaHeight();
    renderInspectArea();
    const urls = extractUrls(urlInput.value);
    const plat = urls.length === 1 ? detectPlatform(urls[0]) : null;
    const canInspectWithoutEngine = plat?.id === "spotify" || plat?.id === "apple_music";
    if (urls.length === 1 && (store.engineStatus?.ready || canInspectWithoutEngine)) {
      runInspect();
    } else if (urls.length > 1) {
      actions.toast(`Batch ready: ${urls.length} URLs`);
    }
  });

  async function runInspect() {
    const val = urlInput.value.trim();
    if (!val) {
      actions.toast("Paste a media URL first", true);
      return;
    }
    store.setUrlInput(val);
    const urls = extractUrls(val);
    if (urls.length > 1) {
      renderInspectArea();
      actions.toast(`${urls.length} URLs in batch — click QUEUE ${urls.length} URLS or DOWNLOAD NOW`);
      return;
    }
    const plat = detectPlatform(urls[0] || val);
    const canInspectWithoutEngine = plat?.id === "spotify" || plat?.id === "apple_music";
    if (!store.engineStatus?.ready && !canInspectWithoutEngine) {
      actions.toast("Install the yt-dlp engine first (top banner)", true);
      return;
    }
    await store.inspectUrl(val);
  }

  btnInspect.addEventListener("click", runInspect);

  btnQuickAdd.addEventListener("click", async () => {
    store.setUrlInput(urlInput.value.trim());
    try {
      const count = await store.enqueueCurrentSelection();
      actions.toast(`Added ${count} item${count === 1 ? "" : "s"} to download queue`);
      urlInput.value = "";
      store.setUrlInput("");
      store.setInspected(null, null);
      syncTextareaHeight();
      renderInspectArea();
      store.setActiveTab("queue");
    } catch (err) {
      actions.toast(err.message || String(err), true);
    }
  });

  function renderBanner() {
    const eng = store.engineStatus;
    const inst = store.engineInstallState;
    if (inst?.running) {
      bannerEl.innerHTML = `
        <div class="engine-banner">
          <div class="engine-banner-copy" style="flex:1">
            <div class="engine-banner-title">INSTALLING ENGINE · ${esc(inst.component?.toUpperCase() || "")}</div>
            <div class="engine-banner-desc">${esc(inst.message || "Downloading official release binaries...")}</div>
            <div class="job-progress-track" style="margin-top:6px">
              <div class="job-progress-fill is-active" style="width:${Math.round(inst.percent || 0)}%"></div>
            </div>
          </div>
          <span class="tag-pill accent-amber">${Math.round(inst.percent || 0)}%</span>
        </div>
      `;
      return;
    }

    if (!eng || (eng.ytDlp?.available && eng.ffmpeg?.available)) {
      bannerEl.innerHTML = "";
      return;
    }

    const missing = [];
    if (!eng.ytDlp?.available) missing.push("yt-dlp");
    if (!eng.ffmpeg?.available) missing.push("ffmpeg");
    if (!eng.deno?.available) missing.push("deno");

    bannerEl.innerHTML = `
      <div class="engine-banner">
        <div class="engine-banner-copy">
          <div class="engine-banner-title">ENGINE SETUP REQUIRED (${esc(missing.join(" · "))})</div>
          <div class="engine-banner-desc">Download official yt-dlp, FFmpeg muxer, and Deno JS runtime cleanly into YT Studio app data — no system PATH changes.</div>
        </div>
        <button type="button" class="action-btn warn" id="btnBannerInstall">INSTALL ENGINE</button>
      </div>
    `;
    bannerEl.querySelector("#btnBannerInstall")?.addEventListener("click", () => {
      actions.installEngine(missing);
    });
  }

  function renderInspectArea() {
    btnInspect.disabled = store.inspecting;
    btnInspect.textContent = store.inspecting ? "INSPECTING..." : "INSPECT";

    if (store.inspecting) {
      inspectArea.innerHTML = `
        <div class="media-preview-card">
          <div class="media-meta-col">
            <div class="media-title">Fetching media metadata &amp; available streams...</div>
            <div class="media-sub">Querying source for title, resolutions, codecs, chapters, and subtitles</div>
          </div>
        </div>
      `;
      return;
    }

    if (store.inspectError) {
      inspectArea.innerHTML = `
        <div class="media-preview-card" style="border-color:rgba(255,90,82,0.4)">
          <div class="media-meta-col">
            <div class="media-title" style="color:#fca5a5">Inspection Failed</div>
            <div class="media-sub">${esc(store.inspectError)}</div>
          </div>
          <button type="button" class="action-btn sm" id="btnClearInspectErr">DISMISS</button>
        </div>
      `;
      inspectArea.querySelector("#btnClearInspectErr")?.addEventListener("click", () => {
        store.setInspected(null, null);
      });
      return;
    }

    const batchUrls = extractUrls(store.urlInput);
    if (batchUrls.length > 1) {
      inspectArea.innerHTML = `
        <div style="display:flex;flex-direction:column;gap:8px;margin-top:4px">
          <div class="card-head">
            <div style="display:flex;align-items:center;gap:8px">
              <span class="tag-pill accent-teal">BATCH · ${batchUrls.length} URLS</span>
              <span class="micro-label">ALL WILL DOWNLOAD USING ACTIVE STYLE &amp; QUALITY</span>
            </div>
            <div style="display:flex;gap:6px">
              <button type="button" class="action-btn sm" id="btnClearBatch">CLEAR</button>
              <button type="button" class="action-btn sm primary" id="btnQueueBatch">QUEUE ${batchUrls.length} URLS</button>
            </div>
          </div>
          <div class="playlist-list">
            ${batchUrls
              .map((u, i) => {
                const plat = detectPlatform(u);
                return `
              <div class="playlist-item checked" style="cursor:default">
                <span class="playlist-idx">#${String(i + 1).padStart(2, "0")}</span>
                ${plat ? `<span class="tag-pill ${plat.badgeClass}" style="flex-shrink:0">${plat.label}</span>` : ""}
                <span class="playlist-title stream-mono" style="font-size:10.5px">${esc(u)}</span>
                <button type="button" class="action-btn sm" style="padding:1px 6px;font-size:9px" data-rmbatch="${i}" title="Remove from batch">✕</button>
              </div>
            `;
              })
              .join("")}
          </div>
        </div>
      `;
      inspectArea.querySelector("#btnClearBatch")?.addEventListener("click", () => {
        urlInput.value = "";
        store.setUrlInput("");
        syncTextareaHeight();
        renderInspectArea();
      });
      inspectArea.querySelector("#btnQueueBatch")?.addEventListener("click", async () => {
        try {
          const n = await store.enqueueCurrentSelection();
          actions.toast(`Queued ${n} batch URLs`);
          urlInput.value = "";
          store.setUrlInput("");
          syncTextareaHeight();
          renderInspectArea();
          store.setActiveTab("queue");
        } catch (err) {
          actions.toast(err.message || String(err), true);
        }
      });
      inspectArea.querySelectorAll("[data-rmbatch]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const next = batchUrls.filter((_, idx) => idx !== Number(btn.dataset.rmbatch));
          urlInput.value = next.join("\n");
          store.setUrlInput(urlInput.value);
          syncTextareaHeight();
          renderInspectArea();
        });
      });
      return;
    }

    const m = store.inspected;
    if (!m) {
      inspectArea.innerHTML = `
        <div class="supported-sites-strip">
          ${SUPPORTED_PLATFORMS.map((p) => `<span class="site-chip">${esc(p)}</span>`).join("")}
        </div>
      `;
      return;
    }

    if (m.kind === "playlist") {
      const total = m.entries?.length || 0;
      const selCount = store.selectedPlaylistUrls.size;
      inspectArea.innerHTML = `
        <div style="display:flex;flex-direction:column;gap:8px;margin-top:4px">
          <div class="card-head">
            <div>
              <span class="tag-pill accent-purple">PLAYLIST · ${total} ITEMS</span>
              <span style="margin-left:8px;font-weight:700;font-size:12px">${esc(m.title)}</span>
              <span style="margin-left:6px;font-size:11px;color:var(--text-muted)">by ${esc(m.uploader)}</span>
            </div>
            <div style="display:flex;align-items:center;gap:6px">
              <input type="text" id="plRangeInput" class="studio-input" style="width:94px;padding:4px 7px;font-size:10px" placeholder="e.g. 1-10" value="${esc(rangeText)}" />
              <button type="button" class="action-btn sm" id="btnPlRange">APPLY</button>
              <button type="button" class="action-btn sm" id="btnPlAll">ALL</button>
              <button type="button" class="action-btn sm" id="btnPlNone">NONE</button>
              <button type="button" class="action-btn sm" id="btnClearMedia">CLEAR</button>
            </div>
          </div>
          <div class="playlist-list">
            ${(m.entries || [])
              .map((entry) => {
                const checked = store.selectedPlaylistUrls.has(entry.url);
                return `
                  <label class="playlist-item ${checked ? "checked" : ""}" data-url="${esc(entry.url)}">
                    <input type="checkbox" ${checked ? "checked" : ""} />
                    <span class="playlist-idx">#${String(entry.index).padStart(2, "0")}</span>
                    <span class="playlist-title">${esc(entry.title)}</span>
                    <span class="stream-mono" style="color:var(--text-muted)">${formatDuration(entry.duration)}</span>
                  </label>
                `;
              })
              .join("")}
          </div>
          <div style="display:flex;justify-content:space-between;align-items:center">
            <span class="micro-label">${selCount} OF ${total} SELECTED FOR QUEUE</span>
            <button type="button" class="action-btn primary sm" id="btnQueueSelected" ${selCount === 0 ? "disabled" : ""}>QUEUE ${selCount} SELECTED</button>
          </div>
        </div>
      `;

      inspectArea.querySelectorAll(".playlist-item").forEach((row) => {
        row.addEventListener("change", (ev) => {
          const u = row.dataset.url;
          if (ev.target.checked) store.selectedPlaylistUrls.add(u);
          else store.selectedPlaylistUrls.delete(u);
          renderInspectArea();
          store.emit("inspected", { media: store.inspected, error: null });
        });
      });

      inspectArea.querySelector("#btnPlAll")?.addEventListener("click", () => {
        for (const e of m.entries || []) store.selectedPlaylistUrls.add(e.url);
        renderInspectArea();
        store.emit("inspected", { media: store.inspected, error: null });
      });

      inspectArea.querySelector("#btnPlNone")?.addEventListener("click", () => {
        store.selectedPlaylistUrls.clear();
        renderInspectArea();
        store.emit("inspected", { media: store.inspected, error: null });
      });

      inspectArea.querySelector("#btnPlRange")?.addEventListener("click", () => {
        const raw = inspectArea.querySelector("#plRangeInput").value.trim();
        rangeText = raw;
        const match = raw.match(/^(\d+)\s*-\s*(\d+)$/);
        if (!match) {
          actions.toast("Use range format like 1-10", true);
          return;
        }
        const a = Number(match[1]);
        const b = Number(match[2]);
        store.selectedPlaylistUrls.clear();
        for (const e of m.entries || []) {
          if (e.index >= Math.min(a, b) && e.index <= Math.max(a, b)) {
            store.selectedPlaylistUrls.add(e.url);
          }
        }
        renderInspectArea();
        store.emit("inspected", { media: store.inspected, error: null });
      });

      inspectArea.querySelector("#btnClearMedia")?.addEventListener("click", () => {
        store.setInspected(null, null);
      });

      inspectArea.querySelector("#btnQueueSelected")?.addEventListener("click", async () => {
        try {
          const n = await store.enqueueCurrentSelection();
          actions.toast(`Queued ${n} playlist items`);
          store.setActiveTab("queue");
        } catch (err) {
          actions.toast(err.message || String(err), true);
        }
      });
      return;
    }

    // Inspected single video / track
    const maxH = m.availableHeights?.[0];
    const hasHdr = (m.videoStreams || []).some((s) => s.isHdr);
    const has60 = (m.videoStreams || []).some((s) => (s.fps || 0) >= 50);
    const plat = detectPlatform(m.url);
    inspectArea.innerHTML = `
      <div class="media-preview-card">
        <div class="media-thumb-wrap">
          ${m.thumbnail ? `<img src="${esc(m.thumbnail)}" alt="" />` : ""}
          ${m.duration ? `<span class="media-dur-badge">${formatDuration(m.duration)}</span>` : ""}
        </div>
        <div class="media-meta-col">
          <div class="media-title">${esc(m.title)}</div>
          <div class="media-sub">
            <span>${esc(m.uploader)}</span>
            ${m.viewCount ? `<span>· ${Number(m.viewCount).toLocaleString()} views</span>` : ""}
          </div>
          <div class="meta-badges">
            ${plat ? `<span class="tag-pill ${plat.badgeClass}">${esc(plat.label)}${plat.id === "spotify" || plat.id === "apple_music" ? " · YT AUDIO" : ""}</span>` : ""}
            ${maxH ? `<span class="tag-pill accent-pink">MAX ${maxH}p</span>` : ""}
            ${has60 ? `<span class="tag-pill accent-teal">60 FPS</span>` : ""}
            ${hasHdr ? `<span class="tag-pill accent-amber">HDR</span>` : ""}
            ${m.chapters?.length ? `<span class="tag-pill">${m.chapters.length} CHAPTERS</span>` : ""}
            ${m.subtitleLangs?.length ? `<span class="tag-pill">${m.subtitleLangs.length} SUB LANGS</span>` : ""}
            ${(m.videoStreams?.length || m.audioStreams?.length) ? `<span class="tag-pill">${(m.videoStreams?.length || 0)}V / ${(m.audioStreams?.length || 0)}A STREAMS</span>` : ""}
          </div>
        </div>
        <button type="button" class="action-btn sm" id="btnClearMedia" title="Clear Inspected Media">CLEAR</button>
      </div>
    `;
    inspectArea.querySelector("#btnClearMedia")?.addEventListener("click", () => {
      store.setInspected(null, null);
    });
  }

  // Mount Style Card shell once so quick presets, mode seg, and 3 style tiles never lose hover/click state
  styleCard.innerHTML = `
    <div class="card-head" style="flex-wrap:wrap;gap:8px">
      <span class="card-title">DOWNLOAD STYLE &amp; QUALITY</span>
      <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
        <div class="quick-presets-bar">
          ${QUICK_PRESETS.map((p) => `<button type="button" class="mini-pill" data-qpreset="${p.id}">${p.label}</button>`).join("")}
        </div>
        <div class="seg-group" id="capQualModeSeg">
          <button type="button" class="seg-btn active" data-qmode="presets">PRESETS</button>
          <button type="button" class="seg-btn" data-qmode="streams">EXACT STREAMS</button>
        </div>
      </div>
    </div>

    <div class="style-card-grid">
      <button type="button" class="style-choice-btn" style="--choice-accent:#ec2f8c" data-style="video_audio">
        <div class="style-choice-top">
          <span class="style-choice-name">VIDEO + AUDIO</span>
          <span class="style-choice-dot"></span>
        </div>
        <span class="style-choice-desc">Full muxed MP4, MKV or WebM</span>
      </button>

      <button type="button" class="style-choice-btn" style="--choice-accent:#2dd4bf" data-style="audio_only">
        <div class="style-choice-top">
          <span class="style-choice-name">AUDIO ONLY</span>
          <span class="style-choice-dot"></span>
        </div>
        <span class="style-choice-desc">MP3, FLAC, WAV, M4A or Opus + tags</span>
      </button>

      <button type="button" class="style-choice-btn" style="--choice-accent:#a832f5" data-style="video_only">
        <div class="style-choice-top">
          <span class="style-choice-name">VIDEO ONLY</span>
          <span class="style-choice-dot"></span>
        </div>
        <span class="style-choice-desc">Muted clean video stream for editing</span>
      </button>
    </div>

    <div id="capStyleBody" style="display:flex;flex-direction:column;gap:11px"></div>
  `;

  const styleBody = styleCard.querySelector("#capStyleBody");
  let lastStyleBodyKey = null;

  styleCard.querySelectorAll("[data-qpreset]").forEach((b) => {
    b.addEventListener("click", () => {
      const preset = QUICK_PRESETS.find((p) => p.id === b.dataset.qpreset);
      if (!preset) return;
      qualityMode = "presets";
      store.updateOptions(preset.patch);
    });
  });

  styleCard.querySelectorAll("[data-style]").forEach((b) => {
    b.addEventListener("click", () => {
      store.updateOptions({ style: b.dataset.style });
    });
  });

  styleCard.querySelectorAll("[data-qmode]").forEach((b) => {
    b.addEventListener("click", () => {
      qualityMode = b.dataset.qmode;
      if (qualityMode === "streams" && store.inspected?.kind === "video") {
        store.updateOptions({ codecProfile: "custom_stream" }, false);
      } else if (qualityMode === "presets" && store.options.codecProfile === "custom_stream") {
        store.updateOptions({ codecProfile: "universal_h264" });
      }
      renderStyleCard();
    });
  });

  styleBody.addEventListener("click", (ev) => {
    if (ev.target?.closest?.("#btnStreamInspectNow")) {
      runInspect();
      return;
    }
    const qualBtn = ev.target?.closest?.("[data-qual]");
    if (qualBtn) {
      const patch = { qualityPreset: qualBtn.dataset.qual };
      if (store.options.codecProfile === "custom_stream") patch.codecProfile = "universal_h264";
      store.updateOptions(patch);
      return;
    }
    const audBtn = ev.target?.closest?.("[data-audfmt]");
    if (audBtn) {
      store.updateOptions({ container: audBtn.dataset.audfmt });
      return;
    }
    const contBtn = ev.target?.closest?.("[data-container]");
    if (contBtn) {
      store.updateOptions({ container: contBtn.dataset.container });
      return;
    }
    const codecBtn = ev.target?.closest?.("[data-codec]");
    if (codecBtn) {
      store.updateOptions({ codecProfile: codecBtn.dataset.codec });
      return;
    }
    const fpsBtn = ev.target?.closest?.("[data-fps]");
    if (fpsBtn) {
      const v = fpsBtn.dataset.fps ? Number(fpsBtn.dataset.fps) : null;
      store.updateOptions({ fpsCap: v });
      return;
    }
    const brBtn = ev.target?.closest?.("[data-br]");
    if (brBtn) {
      store.updateOptions({ audioBitrate: brBtn.dataset.br });
      return;
    }
    const vidBtn = ev.target?.closest?.("[data-vid]");
    if (vidBtn) {
      store.updateOptions({ codecProfile: "custom_stream", customVideoFormatId: vidBtn.dataset.vid }, false);
      return;
    }
    const aidBtn = ev.target?.closest?.("[data-aid]");
    if (aidBtn) {
      store.updateOptions({ codecProfile: "custom_stream", customAudioFormatId: aidBtn.dataset.aid }, false);
    }
  });

  function renderStyleCard() {
    const o = store.options;
    const isAudio = o.style === "audio_only";
    const isVideoOnly = o.style === "video_only";
    const inspected = store.inspected?.kind === "video" ? store.inspected : null;
    const maxAvailH = inspected?.availableHeights?.[0] || 99999;

    const glow = isAudio ? "var(--glow-teal)" : isVideoOnly ? "var(--glow-purple)" : "var(--glow-pink)";
    styleCard.style.setProperty("--card-glow", glow);

    // Sync persistent header controls in place
    styleCard.querySelectorAll("[data-qpreset]").forEach((btn) => {
      const p = QUICK_PRESETS.find((x) => x.id === btn.dataset.qpreset);
      const isMatch =
        p &&
        o.style === p.patch.style &&
        o.container === p.patch.container &&
        (p.patch.style === "audio_only"
          ? o.audioBitrate === p.patch.audioBitrate
          : o.qualityPreset === p.patch.qualityPreset && o.codecProfile === p.patch.codecProfile);
      btn.classList.toggle("active", Boolean(isMatch));
    });

    styleCard.querySelectorAll("[data-qmode]").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.qmode === qualityMode);
    });

    styleCard.querySelectorAll("[data-style]").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.style === o.style);
    });

    const isLossless = isAudio && (o.container === "flac" || o.container === "wav");
    const bodyKey =
      qualityMode === "streams"
        ? `streams:${o.style}:${inspected ? inspected.url : "none"}`
        : isAudio
        ? `audio:${isLossless ? "lossless" : "lossy"}`
        : "video";

    if (bodyKey !== lastStyleBodyKey) {
      lastStyleBodyKey = bodyKey;
      if (qualityMode === "streams") {
        if (!inspected) {
          styleBody.innerHTML = `
            <div class="empty-state" style="min-height:140px;padding:18px">
              <div class="micro-label">EXACT STREAM PICKER</div>
              <p>Inspect a YouTube video URL above to pick individual video &amp; audio stream IDs (AV1, VP9, H.264, HDR, Opus, AAC).</p>
              <button type="button" class="action-btn sm primary" id="btnStreamInspectNow" style="margin-top:6px">INSPECT CURRENT URL</button>
            </div>
          `;
        } else {
          const vRows = (inspected.videoStreams || [])
            .slice(0, 24)
            .map((s) => {
              const res = s.height ? `${s.height}p${s.fps >= 48 ? Math.round(s.fps) : ""}` : s.formatNote || "VIDEO";
              return `
                <button type="button" class="stream-row" data-vid="${esc(s.formatId)}">
                  <span class="stream-row-left">
                    <span class="stream-id-tag">${esc(s.formatId)}</span>
                    <strong>${esc(res)}</strong>
                    <span>${esc(s.codecLabel)}${s.isHdr ? " HDR" : ""}</span>
                  </span>
                  <span class="stream-mono">${s.filesize ? formatBytes(s.filesize) : s.tbr ? `${Math.round(s.tbr)}k` : "—"}</span>
                </button>
              `;
            })
            .join("");

          const aRows = (inspected.audioStreams || [])
            .slice(0, 16)
            .map((s) => {
              const ch = s.audioChannels ? `${s.audioChannels}ch` : "";
              return `
                <button type="button" class="stream-row" data-aid="${esc(s.formatId)}">
                  <span class="stream-row-left">
                    <span class="stream-id-tag">${esc(s.formatId)}</span>
                    <strong>${esc(s.codecLabel)}</strong>
                    <span>${s.abr ? `${Math.round(s.abr)}k` : ""} ${ch} ${s.language ? `· ${esc(s.language)}` : ""}</span>
                  </span>
                  <span class="stream-mono">${s.filesize ? formatBytes(s.filesize) : "—"}</span>
                </button>
              `;
            })
            .join("");

          styleBody.innerHTML = `
            <div class="stream-picker-grid">
              ${
                !isAudio
                  ? `<div class="stream-col">
                      <div class="micro-label" style="padding:2px 4px">VIDEO STREAMS (${inspected.videoStreams.length})</div>
                      ${vRows || '<div class="micro-label" style="padding:8px">No video streams</div>'}
                    </div>`
                  : ""
              }
              ${
                !isVideoOnly
                  ? `<div class="stream-col" ${isAudio ? 'style="grid-column:1 / -1"' : ""}>
                      <div class="micro-label" style="padding:2px 4px">AUDIO STREAMS (${inspected.audioStreams.length})</div>
                      ${aRows || '<div class="micro-label" style="padding:8px">No audio streams</div>'}
                    </div>`
                  : ""
              }
            </div>
            <div class="inline-controls-row">
              <span class="micro-label">CONTAINER</span>
              <div class="seg-group" id="capContainerSeg">
                ${(isAudio ? ["mp3", "flac", "wav", "m4a", "opus"] : ["mp4", "mkv", "webm"])
                  .map((c) => `<button type="button" class="seg-btn" data-container="${c}">${c.toUpperCase()}</button>`)
                  .join("")}
              </div>
            </div>
          `;
        }
      } else if (isAudio) {
        styleBody.innerHTML = `
          <div class="micro-label">AUDIO FORMAT</div>
          <div class="quality-grid">
            ${AUDIO_FORMATS.map(
              (f) => `
                <button type="button" class="qual-tile" data-audfmt="${f.id}">
                  <span class="qual-tile-main">${f.label}</span>
                  <span class="qual-tile-sub">${f.sub}</span>
                </button>
              `
            ).join("")}
          </div>
          <div class="inline-controls-row">
            <div class="ctrl-cluster">
              <span class="micro-label">QUALITY</span>
              <div class="seg-group" id="capBitrateSeg">
                ${
                  isLossless
                    ? `<button type="button" class="seg-btn active" disabled>LOSSLESS SOURCE</button>`
                    : AUDIO_BITRATES.map(
                        (b) => `<button type="button" class="seg-btn" data-br="${b.id}">${b.label}</button>`
                      ).join("")
                }
              </div>
            </div>
            <span class="tag-pill accent-amber" id="capWavWarn" hidden>WAV SKIPS EMBEDDED ART</span>
          </div>
        `;
      } else {
        styleBody.innerHTML = `
          <div class="micro-label">VIDEO RESOLUTION CAP</div>
          <div class="quality-grid">
            ${VIDEO_QUALITIES.map(
              (q) => `
                <button type="button" class="qual-tile" data-qual="${q.id}">
                  <span class="qual-tile-main">${q.label}</span>
                  <span class="qual-tile-sub" data-qual-sub="${q.id}">${q.sub}</span>
                </button>
              `
            ).join("")}
          </div>

          <div class="inline-controls-row">
            <div class="ctrl-cluster">
              <span class="micro-label">CONTAINER</span>
              <div class="seg-group" id="capContainerSeg">
                ${["mp4", "mkv", "webm"]
                  .map((c) => `<button type="button" class="seg-btn" data-container="${c}">${c.toUpperCase()}</button>`)
                  .join("")}
              </div>
            </div>

            <div class="ctrl-cluster">
              <span class="micro-label">CODEC</span>
              <div class="seg-group" id="capCodecSeg">
                <button type="button" class="seg-btn" data-codec="universal_h264" title="Best compatibility with Windows, macOS, Premiere &amp; phones">H.264 UNIVERSAL</button>
                <button type="button" class="seg-btn" data-codec="best_modern" title="Highest efficiency &amp; 4K HDR (AV1 / VP9 + Opus)">BEST AV1 · VP9</button>
              </div>
            </div>

            <div class="ctrl-cluster">
              <span class="micro-label">FPS</span>
              <div class="seg-group" id="capFpsSeg">
                <button type="button" class="seg-btn" data-fps="">ANY</button>
                <button type="button" class="seg-btn" data-fps="60">60</button>
                <button type="button" class="seg-btn" data-fps="30">30</button>
              </div>
            </div>
          </div>
        `;
      }
    }

    // Sync active states & dynamic subtitles in place (zero DOM teardown!)
    if (qualityMode === "streams") {
      styleBody.querySelectorAll("[data-vid]").forEach((btn) => {
        btn.classList.toggle("selected", o.codecProfile === "custom_stream" && o.customVideoFormatId === btn.dataset.vid);
      });
      styleBody.querySelectorAll("[data-aid]").forEach((btn) => {
        btn.classList.toggle("selected", o.codecProfile === "custom_stream" && o.customAudioFormatId === btn.dataset.aid);
      });
      styleBody.querySelectorAll("[data-container]").forEach((btn) => {
        btn.classList.toggle("active", o.container === btn.dataset.container);
      });
    } else if (isAudio) {
      styleBody.querySelectorAll("[data-audfmt]").forEach((btn) => {
        btn.classList.toggle("active", o.container === btn.dataset.audfmt);
      });
      styleBody.querySelectorAll("[data-br]").forEach((btn) => {
        btn.classList.toggle("active", o.audioBitrate === btn.dataset.br);
      });
      const wavWarn = styleBody.querySelector("#capWavWarn");
      if (wavWarn) wavWarn.hidden = o.container !== "wav";
    } else {
      styleBody.querySelectorAll("[data-qual]").forEach((btn) => {
        const q = VIDEO_QUALITIES.find((x) => x.id === btn.dataset.qual);
        if (!q) return;
        const unavailable = q.id !== "best" && inspected && Number(q.id) > maxAvailH;
        const est = estimateSizeForHeight(inspected, q.id, o.style);
        const active = o.codecProfile !== "custom_stream" && o.qualityPreset === q.id;
        btn.classList.toggle("active", active);
        btn.classList.toggle("unavailable", Boolean(unavailable));
        btn.title = unavailable ? "Higher than inspected video max resolution" : `Cap at ${q.label}`;
        const subEl = btn.querySelector("[data-qual-sub]");
        if (subEl) subEl.textContent = est || (unavailable ? "N/A" : q.sub);
      });
      styleBody.querySelectorAll("[data-container]").forEach((btn) => {
        btn.classList.toggle("active", o.container === btn.dataset.container);
      });
      styleBody.querySelectorAll("[data-codec]").forEach((btn) => {
        btn.classList.toggle("active", o.codecProfile === btn.dataset.codec);
      });
      styleBody.querySelectorAll("[data-fps]").forEach((btn) => {
        const fpsVal = btn.dataset.fps ? Number(btn.dataset.fps) : null;
        btn.classList.toggle("active", (o.fpsCap || null) === fpsVal);
      });
    }
  }

  // Mount Trim Card shell once so #togTrim & #togForceKf switches glide smoothly in place
  trimCard.innerHTML = `
    <div class="card-head">
      <div style="display:flex;align-items:center;gap:10px">
        <span class="card-title">CLIP / TIME-RANGE TRIM</span>
        <span class="tag-pill accent-amber" id="trimRangeBadge" hidden>00:00:00 → END</span>
      </div>
      <button type="button" class="switch-toggle" id="togTrim" title="Enable Clip Range Trim"></button>
    </div>
    <div id="capTrimBody" style="display:flex;flex-direction:column;gap:11px" hidden>
      <div id="capClipSliderSlot"></div>
      <div class="clip-inputs-row">
        <div class="ctrl-cluster">
          <span class="micro-label">START</span>
          <input type="text" id="trimStartInput" class="studio-input clip-time-input" placeholder="00:00:00" />
        </div>
        <div class="ctrl-cluster">
          <span class="micro-label">END</span>
          <input type="text" id="trimEndInput" class="studio-input clip-time-input" placeholder="00:01:00" />
        </div>
        <span class="tag-pill" id="trimLenBadge" hidden></span>
        <div class="ctrl-cluster" style="margin-left:auto">
          <span class="micro-label" title="Re-encodes cut points for exact frame accuracy (slower)">FRAME-ACCURATE</span>
          <button type="button" class="switch-toggle" id="togForceKf"></button>
        </div>
      </div>
      <div id="capTrimChaptersSlot"></div>
    </div>
  `;

  const trimRangeBadge = trimCard.querySelector("#trimRangeBadge");
  const togTrim = trimCard.querySelector("#togTrim");
  const trimBody = trimCard.querySelector("#capTrimBody");
  const clipSliderSlot = trimCard.querySelector("#capClipSliderSlot");
  const trimStartInput = trimCard.querySelector("#trimStartInput");
  const trimEndInput = trimCard.querySelector("#trimEndInput");
  const trimLenBadge = trimCard.querySelector("#trimLenBadge");
  const togForceKf = trimCard.querySelector("#togForceKf");
  const trimChaptersSlot = trimCard.querySelector("#capTrimChaptersSlot");
  let lastTrimSliderKey = null;

  togTrim.addEventListener("click", () => {
    const next = !store.options.trimEnabled;
    togTrim.classList.toggle("on", next);
    store.updateOptions({ trimEnabled: next }, false);
  });

  trimStartInput.addEventListener("change", (ev) => {
    store.updateOptions({ trimStart: ev.target.value.trim() || "00:00:00" }, false);
  });

  trimEndInput.addEventListener("change", (ev) => {
    store.updateOptions({ trimEnd: ev.target.value.trim() || null }, false);
  });

  togForceKf.addEventListener("click", () => {
    const next = !store.options.forceKeyframes;
    togForceKf.classList.toggle("on", next);
    store.updateOptions({ forceKeyframes: next }, false);
  });

  trimChaptersSlot.addEventListener("click", (ev) => {
    const btn = ev.target?.closest?.("[data-chidx]");
    if (!btn) return;
    const inspected = store.inspected?.kind === "video" ? store.inspected : null;
    const ch = inspected?.chapters?.[Number(btn.dataset.chidx)];
    if (!ch) return;
    store.updateOptions(
      {
        trimStart: formatTimestamp(ch.startTime),
        trimEnd: formatTimestamp(ch.endTime),
      },
      false
    );
  });

  function renderTrimCard() {
    const o = store.options;
    const inspected = store.inspected?.kind === "video" ? store.inspected : null;
    const dur = inspected?.duration || 0;
    const startSec = parseTimestamp(o.trimStart) ?? 0;
    const endSec = parseTimestamp(o.trimEnd) ?? (dur || 60);
    const clipLen = Math.max(0, endSec - startSec);

    togTrim.classList.toggle("on", Boolean(o.trimEnabled));
    trimRangeBadge.hidden = !o.trimEnabled;
    if (o.trimEnabled) {
      trimRangeBadge.textContent = `${o.trimStart || "00:00:00"} → ${o.trimEnd || "END"}`;
    }
    trimBody.hidden = !o.trimEnabled;
    togForceKf.classList.toggle("on", Boolean(o.forceKeyframes));

    if (!o.trimEnabled) {
      lastTrimSliderKey = null;
      return;
    }

    if (document.activeElement !== trimStartInput) {
      trimStartInput.value = o.trimStart || "00:00:00";
    }
    if (document.activeElement !== trimEndInput) {
      trimEndInput.value = o.trimEnd || (dur ? formatTimestamp(dur) : "");
    }
    trimLenBadge.hidden = !(dur > 0);
    if (dur > 0) {
      trimLenBadge.textContent = `LENGTH ${formatDuration(clipLen)}`;
    }

    const sliderKey = `${inspected?.url || ""}:${dur}:${startSec}:${endSec}:${inspected?.chapters?.length || 0}`;
    if (sliderKey !== lastTrimSliderKey) {
      lastTrimSliderKey = sliderKey;
      if (dur > 1) {
        renderClipSlider(clipSliderSlot, {
          duration: dur,
          startSec,
          endSec,
          chapters: inspected?.chapters || [],
          onChange: (ns, ne) => {
            const sStr = formatTimestamp(ns);
            const eStr = formatTimestamp(ne);
            trimStartInput.value = sStr;
            trimEndInput.value = eStr;
            trimRangeBadge.textContent = `${sStr} → ${eStr}`;
            trimLenBadge.textContent = `LENGTH ${formatDuration(Math.max(0, ne - ns))}`;
            store.options.trimStart = sStr;
            store.options.trimEnd = eStr;
            lastTrimSliderKey = `${inspected?.url || ""}:${dur}:${ns}:${ne}:${inspected?.chapters?.length || 0}`;
            store.emit("trim-preview", store.options);
          },
        });
      } else {
        clipSliderSlot.innerHTML = "";
      }

      if (inspected?.chapters?.length) {
        trimChaptersSlot.innerHTML = `
          <div class="micro-label" style="margin-bottom:6px">SNAP TO CHAPTER</div>
          <div class="chapter-chip-strip">
            ${inspected.chapters
              .map(
                (ch, i) => `<button type="button" class="chapter-chip" data-chidx="${i}">${esc(ch.title)} · ${formatDuration(ch.startTime)}</button>`
              )
              .join("")}
          </div>
        `;
      } else {
        trimChaptersSlot.innerHTML = "";
      }
    }
  }

  // Mount Extras Card once so switches (#togSubAuto, #togThumb, #togMeta), #capChaptersSeg,
  // SponsorBlock pills, and dropdowns update in place with zero innerHTML teardown
  extrasCard.innerHTML = `
    <div class="card-head">
      <span class="card-title">EXTRAS · SUBTITLES · CHAPTERS · SPONSORBLOCK · AUTH</span>
    </div>

    <div class="extras-grid">
      <div class="extra-box">
        <div class="extra-row">
          <span class="micro-label">SUBTITLES</span>
          <select class="dock-select" id="extSubMode" style="width:132px">
            <option value="off">Off</option>
            <option value="embed">Embed in Video</option>
            <option value="save_srt">Save .SRT</option>
            <option value="save_vtt">Save .VTT</option>
          </select>
        </div>
        <div class="extra-row">
          <input type="text" class="studio-input" id="extSubLangs" style="height:26px;padding:0 8px;font-size:10.5px;border-radius:7px" placeholder="en,ja or all" />
          <label style="display:flex;align-items:center;gap:6px;font-size:10px;color:var(--text-secondary);white-space:nowrap">
            AUTO
            <button type="button" class="switch-toggle" id="togSubAuto"></button>
          </label>
        </div>
      </div>

      <div class="extra-box">
        <div class="extra-row">
          <span class="micro-label">SPONSORBLOCK</span>
          <select class="dock-select" id="extSbMode" style="width:140px">
            <option value="off">Off</option>
            <option value="mark">Mark Chapters</option>
            <option value="remove">Cut Segments</option>
          </select>
        </div>
        <div class="sb-pills">
          ${SPONSORBLOCK_CATS.map((c) => `<button type="button" class="mini-pill" data-sbcat="${c.id}">${c.label}</button>`).join("")}
        </div>
      </div>

      <div class="extra-box">
        <div class="extra-row">
          <span class="micro-label">CHAPTERS</span>
          <div class="seg-group" id="capChaptersSeg">
            <button type="button" class="seg-btn" data-chap="off">OFF</button>
            <button type="button" class="seg-btn" data-chap="embed">EMBED</button>
            <button type="button" class="seg-btn" data-chap="split">SPLIT</button>
          </div>
        </div>
        <div class="extra-row">
          <span style="font-size:10.5px;color:var(--text-secondary)">Embed Cover Art &amp; Tags</span>
          <div style="display:flex;align-items:center;gap:8px">
            <span class="micro-label">ART</span>
            <button type="button" class="switch-toggle" id="togThumb"></button>
            <span class="micro-label">META</span>
            <button type="button" class="switch-toggle" id="togMeta"></button>
          </div>
        </div>
      </div>

      <div class="extra-box">
        <div class="extra-row">
          <span class="micro-label">BROWSER COOKIES</span>
          <select class="dock-select" id="extCookiesSel" style="width:154px">
            ${BROWSER_CHOICES.map((b) => `<option value="${b.id}">${b.label}</option>`).join("")}
          </select>
        </div>
        <div class="extra-row">
          <span id="extCookiesNote" style="font-size:10px;color:var(--text-muted);overflow:hidden;text-overflow:ellipsis;white-space:nowrap">
            Needed only for age-gated, private, or members videos
          </span>
        </div>
      </div>
    </div>
  `;

  const extSubMode = extrasCard.querySelector("#extSubMode");
  const extSubLangs = extrasCard.querySelector("#extSubLangs");
  const togSubAuto = extrasCard.querySelector("#togSubAuto");
  const extSbMode = extrasCard.querySelector("#extSbMode");
  const sbCatBtns = Array.from(extrasCard.querySelectorAll("[data-sbcat]"));
  const chapBtns = Array.from(extrasCard.querySelectorAll("[data-chap]"));
  const togThumb = extrasCard.querySelector("#togThumb");
  const togMeta = extrasCard.querySelector("#togMeta");
  const extCookiesSel = extrasCard.querySelector("#extCookiesSel");
  const extCookiesNote = extrasCard.querySelector("#extCookiesNote");

  extSubMode.addEventListener("change", (ev) => {
    store.updateOptions({ subtitlesMode: ev.target.value });
  });
  extSubLangs.addEventListener("change", (ev) => {
    store.updateOptions({ subtitlesLangs: ev.target.value.trim() || "en" });
  });
  togSubAuto.addEventListener("click", () => {
    const next = !store.options.subtitlesAuto;
    togSubAuto.classList.toggle("on", next);
    store.updateOptions({ subtitlesAuto: next });
  });
  extSbMode.addEventListener("change", (ev) => {
    store.updateOptions({ sponsorblockMode: ev.target.value });
  });
  sbCatBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      const cur = new Set(store.options.sponsorblockCats || []);
      if (cur.has(btn.dataset.sbcat)) cur.delete(btn.dataset.sbcat);
      else cur.add(btn.dataset.sbcat);
      btn.classList.toggle("active", cur.has(btn.dataset.sbcat));
      store.updateOptions({ sponsorblockCats: Array.from(cur) });
    });
  });
  chapBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      chapBtns.forEach((b) => b.classList.toggle("active", b === btn));
      store.updateOptions({ chaptersMode: btn.dataset.chap });
    });
  });
  togThumb.addEventListener("click", () => {
    const next = !store.options.embedThumbnail;
    togThumb.classList.toggle("on", next);
    store.updateOptions({ embedThumbnail: next });
  });
  togMeta.addEventListener("click", () => {
    const next = !store.options.embedMetadata;
    togMeta.classList.toggle("on", next);
    store.updateOptions({ embedMetadata: next });
  });
  extCookiesSel.addEventListener("change", async (ev) => {
    const v = ev.target.value;
    if (v === "off") {
      store.updateOptions({ cookiesSource: { type: "off" } });
    } else if (v.startsWith("browser:")) {
      store.updateOptions({ cookiesSource: { type: "browser", value: v.slice(8) } });
    } else if (v === "file") {
      const picked = await actions.pickCookiesFile();
      if (picked) {
        store.updateOptions({ cookiesSource: { type: "file", value: picked } });
      } else {
        renderExtrasCard();
      }
    }
  });

  function renderExtrasCard() {
    const o = store.options;
    const ckVal =
      o.cookiesSource?.type === "browser"
        ? `browser:${o.cookiesSource.value}`
        : o.cookiesSource?.type === "file"
        ? "file"
        : "off";

    if (extSubMode.value !== (o.subtitlesMode || "off")) extSubMode.value = o.subtitlesMode || "off";
    if (document.activeElement !== extSubLangs) extSubLangs.value = o.subtitlesLangs || "en";
    togSubAuto.classList.toggle("on", Boolean(o.subtitlesAuto));
    if (extSbMode.value !== (o.sponsorblockMode || "off")) extSbMode.value = o.sponsorblockMode || "off";

    const activeCats = o.sponsorblockCats || [];
    sbCatBtns.forEach((btn) => {
      btn.classList.toggle("active", activeCats.includes(btn.dataset.sbcat));
    });
    chapBtns.forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.chap === (o.chaptersMode || "embed"));
    });

    togThumb.classList.toggle("on", Boolean(o.embedThumbnail));
    togMeta.classList.toggle("on", Boolean(o.embedMetadata));
    if (extCookiesSel.value !== ckVal) extCookiesSel.value = ckVal;
    extCookiesNote.textContent =
      o.cookiesSource?.type === "file"
        ? o.cookiesSource.value
        : "Needed only for age-gated, private, or members videos";
  }

  function renderAll() {
    renderBanner();
    renderInspectArea();
    renderStyleCard();
    renderTrimCard();
    renderExtrasCard();
  }

  store.on("engine", renderBanner);
  store.on("engine-install", renderBanner);
  store.on("inspecting", renderInspectArea);
  store.on("inspected", () => {
    renderInspectArea();
    renderStyleCard();
    renderTrimCard();
  });
  store.on("options", () => {
    renderStyleCard();
    renderTrimCard();
    renderExtrasCard();
  });
  store.on("hydrated", renderAll);

  renderAll();

  return {
    setUrlAndInspect(url) {
      urlInput.value = url;
      store.setUrlInput(url);
      syncTextareaHeight();
      renderInspectArea();
      const urls = extractUrls(url);
      if (urls.length === 1) {
        runInspect();
      } else if (urls.length > 1) {
        actions.toast(`Batch ready: ${urls.length} URLs`);
      }
    },
    focusUrl() {
      urlInput.focus();
      urlInput.select();
    },
  };
}
