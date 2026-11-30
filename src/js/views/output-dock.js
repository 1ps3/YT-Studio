// Right Floating Output Deck (Direct sibling of iD Interface's .master-dock)

import { createSpeedWave } from "../components/speed-wave.js";
import { formatSpeed, extractUrls } from "../store.js";

function esc(s) {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function shortFolder(path) {
  const s = String(path || "").trim();
  if (!s) return "Choose folder...";
  const parts = s.replace(/\\/g, "/").split("/").filter(Boolean);
  if (parts.length <= 2) return s;
  return `…/${parts.slice(-2).join("/")}`;
}

export function createOutputDock(container, store, actions) {
  container.innerHTML = `
    <div class="dock-ambient-glow" aria-hidden="true"></div>
    <div class="dock-header">
      <span class="dock-title">OUTPUT DECK</span>
      <span class="tag-pill" id="dockModeTag">PRESET</span>
    </div>

    <div class="dock-field">
      <span class="micro-label">DOWNLOAD STYLE</span>
      <div class="seg-group" id="dockStyleSeg" style="width:100%">
        <button type="button" class="seg-btn" style="flex:1" data-dstyle="video_audio">VID+AUD</button>
        <button type="button" class="seg-btn" style="flex:1" data-dstyle="audio_only">AUDIO</button>
        <button type="button" class="seg-btn" style="flex:1" data-dstyle="video_only">VIDEO</button>
      </div>
    </div>

    <div class="dock-field" id="dockQualField"></div>

    <div class="dock-field" id="dockFormatField"></div>

    <div class="dock-field">
      <div style="display:flex;align-items:center;justify-content:space-between">
        <span class="micro-label">SAVE LOCATION</span>
        <button type="button" class="action-btn sm" id="btnDockOpenDir" style="padding:2px 6px;font-size:8.5px">OPEN</button>
      </div>
      <button type="button" class="dock-folder-btn" id="btnDockPickDir" title="Click to choose download folder">…</button>
    </div>

    <div class="dock-summary-box">
      <span class="micro-label">ACTIVE RECIPE</span>
      <div class="dock-summary-main" id="dockSummaryMain">1080P · MP4 · H.264</div>
      <div class="dock-summary-sub" id="dockSummarySub">Chapters embedded · Cover art</div>
    </div>

    <button type="button" class="dock-cta-btn" id="btnDockDownload">
      <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
        <path d="M8 2.5v8m0 0l-3.2-3.2M8 10.5l3.2-3.2M2.5 13.5h11" />
      </svg>
      <span id="dockCtaText">DOWNLOAD NOW</span>
    </button>

    <div class="dock-wave-section">
      <div class="dock-wave-head">
        <span class="micro-label">THROUGHPUT</span>
        <span class="dock-wave-val" id="dockSpeedVal">IDLE</span>
      </div>
      <div class="dock-wave-slot" id="dockWaveSlot"></div>
    </div>
  `;

  const modeTag = container.querySelector("#dockModeTag");
  const qualField = container.querySelector("#dockQualField");
  const formatField = container.querySelector("#dockFormatField");
  const btnPickDir = container.querySelector("#btnDockPickDir");
  const btnOpenDir = container.querySelector("#btnDockOpenDir");
  const summaryMain = container.querySelector("#dockSummaryMain");
  const summarySub = container.querySelector("#dockSummarySub");
  const btnDownload = container.querySelector("#btnDockDownload");
  const ctaText = container.querySelector("#dockCtaText");
  const speedVal = container.querySelector("#dockSpeedVal");
  const wave = createSpeedWave(container.querySelector("#dockWaveSlot"));

  container.querySelectorAll("[data-dstyle]").forEach((btn) => {
    btn.addEventListener("click", () => {
      store.updateOptions({ style: btn.dataset.dstyle });
    });
  });

  btnPickDir.addEventListener("click", async () => {
    const picked = await actions.pickOutputFolder(store.options.outputDir);
    if (picked) store.updateOptions({ outputDir: picked });
  });

  btnOpenDir.addEventListener("click", () => {
    actions.openOutputFolder(store.options.outputDir);
  });

  btnDownload.addEventListener("click", async () => {
    if (!store.engineStatus?.ready) {
      actions.toast("Install yt-dlp engine first", true);
      store.setActiveTab("settings");
      return;
    }
    try {
      const n = await store.enqueueCurrentSelection();
      actions.toast(`Queued ${n} download${n === 1 ? "" : "s"}`);
      store.setActiveTab("queue");
    } catch (err) {
      actions.toast(err.message || String(err), true);
    }
  });

  function syncDock() {
    const o = store.options;
    const isAudio = o.style === "audio_only";
    const isVideoOnly = o.style === "video_only";

    container.classList.remove("style-video-audio", "style-audio-only", "style-video-only", "style-trim");
    if (o.trimEnabled) {
      container.classList.add("style-trim");
      wave.setAccent("#f5b83d");
    } else if (isAudio) {
      container.classList.add("style-audio-only");
      wave.setAccent("#2dd4bf");
    } else if (isVideoOnly) {
      container.classList.add("style-video-only");
      wave.setAccent("#a832f5");
    } else {
      container.classList.add("style-video-audio");
      wave.setAccent("#ec2f8c");
    }

    container.querySelectorAll("[data-dstyle]").forEach((b) => {
      b.classList.toggle("active", b.dataset.dstyle === o.style);
    });

    modeTag.textContent = o.codecProfile === "custom_stream" ? "EXACT" : "PRESET";

    if (isAudio) {
      const lossless = o.container === "flac" || o.container === "wav";
      qualField.innerHTML = `
        <span class="micro-label">AUDIO QUALITY</span>
        <select class="dock-select" id="dockBitrateSel" ${lossless ? "disabled" : ""}>
          ${
            lossless
              ? `<option value="0" selected>Lossless Source</option>`
              : `
                <option value="320K" ${o.audioBitrate === "320K" ? "selected" : ""}>320 kbps · Studio</option>
                <option value="256K" ${o.audioBitrate === "256K" ? "selected" : ""}>256 kbps · High</option>
                <option value="192K" ${o.audioBitrate === "192K" ? "selected" : ""}>192 kbps · Balanced</option>
                <option value="128K" ${o.audioBitrate === "128K" ? "selected" : ""}>128 kbps · Compact</option>
                <option value="0" ${o.audioBitrate === "0" ? "selected" : ""}>Best VBR</option>
              `
          }
        </select>
      `;
      formatField.innerHTML = `
        <span class="micro-label">AUDIO FORMAT</span>
        <select class="dock-select" id="dockFmtSel">
          <option value="mp3" ${o.container === "mp3" ? "selected" : ""}>MP3 (Universal)</option>
          <option value="flac" ${o.container === "flac" ? "selected" : ""}>FLAC (Lossless)</option>
          <option value="wav" ${o.container === "wav" ? "selected" : ""}>WAV (Uncompressed)</option>
          <option value="m4a" ${o.container === "m4a" ? "selected" : ""}>M4A (AAC)</option>
          <option value="opus" ${o.container === "opus" ? "selected" : ""}>Opus (Transparent)</option>
        </select>
      `;
      qualField.querySelector("#dockBitrateSel")?.addEventListener("change", (ev) => {
        store.updateOptions({ audioBitrate: ev.target.value });
      });
    } else {
      qualField.innerHTML = `
        <span class="micro-label">MAX RESOLUTION</span>
        <select class="dock-select" id="dockQualSel">
          <option value="best" ${o.qualityPreset === "best" ? "selected" : ""}>Best Available</option>
          <option value="2160" ${o.qualityPreset === "2160" ? "selected" : ""}>4K · 2160p</option>
          <option value="1440" ${o.qualityPreset === "1440" ? "selected" : ""}>2K · 1440p</option>
          <option value="1080" ${o.qualityPreset === "1080" ? "selected" : ""}>Full HD · 1080p</option>
          <option value="720" ${o.qualityPreset === "720" ? "selected" : ""}>HD · 720p</option>
          <option value="480" ${o.qualityPreset === "480" ? "selected" : ""}>SD · 480p</option>
          <option value="360" ${o.qualityPreset === "360" ? "selected" : ""}>360p Compact</option>
        </select>
      `;
      formatField.innerHTML = `
        <span class="micro-label">CONTAINER</span>
        <select class="dock-select" id="dockFmtSel">
          <option value="mp4" ${o.container === "mp4" ? "selected" : ""}>MP4 Container</option>
          <option value="mkv" ${o.container === "mkv" ? "selected" : ""}>MKV Container</option>
          <option value="webm" ${o.container === "webm" ? "selected" : ""}>WebM Container</option>
        </select>
      `;
      qualField.querySelector("#dockQualSel")?.addEventListener("change", (ev) => {
        const patch = { qualityPreset: ev.target.value };
        if (store.options.codecProfile === "custom_stream") patch.codecProfile = "universal_h264";
        store.updateOptions(patch);
      });
    }

    formatField.querySelector("#dockFmtSel")?.addEventListener("change", (ev) => {
      store.updateOptions({ container: ev.target.value });
    });

    btnPickDir.textContent = shortFolder(o.outputDir);
    btnPickDir.title = o.outputDir || "Choose download folder";

    summaryMain.textContent = store.getSummaryBadge();
    const extras = [];
    if (o.trimEnabled) extras.push(`Trim ${o.trimStart || "0:00"}–${o.trimEnd || "End"}`);
    if (o.subtitlesMode !== "off") extras.push(`Subs (${o.subtitlesLangs || "en"})`);
    if (o.chaptersMode !== "off") extras.push(`Chapters`);
    if (o.sponsorblockMode !== "off") extras.push(`SponsorBlock`);
    if (o.cookiesSource?.type !== "off") extras.push(`Cookies`);
    summarySub.textContent = extras.length ? extras.join(" · ") : "Clean standard output";

    // Contextual CTA label
    const urls = extractUrls(store.urlInput);
    if (urls.length > 1) {
      ctaText.textContent = `QUEUE ${urls.length} URLS`;
    } else if (store.inspected?.kind === "playlist") {
      const n = store.selectedPlaylistUrls.size;
      ctaText.textContent = n > 0 ? `QUEUE PLAYLIST (${n})` : "SELECT ITEMS";
    } else {
      ctaText.textContent = "DOWNLOAD NOW";
    }
  }

  store.on("options", syncDock);
  store.on("trim-preview", syncDock);
  store.on("inspected", syncDock);
  store.on("url-input", syncDock);
  store.on("hydrated", syncDock);
  syncDock();

  return {
    pushThroughput(tick) {
      const bps = tick?.speedBps || 0;
      wave.pushSpeed(bps);
      if (tick?.activeCount > 0) {
        speedVal.textContent = bps > 0 ? formatSpeed(bps) : `${tick.activeCount} ACTIVE`;
      } else {
        speedVal.textContent = "IDLE";
      }
    },
  };
}
