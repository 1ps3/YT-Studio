// Compact Mini Downloader Pod:
// Purpose-built Stealth Obsidian mini YouTube downloader with URL paste/drop box,
// inline Inspect preview, quick style & quality selectors, active progress, and live speed graph.

import { openCustomMenu } from "../components/select.js";
import { createSpeedWave } from "../components/speed-wave.js";
import { formatSpeed, formatDuration, formatEta, extractUrls, detectPlatform } from "../store.js";

function esc(s) {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function createCompactWidget(container, store, actions) {
  const root = container.querySelector("#compactPodRoot");
  const cornerGrip = container.querySelector("#compactCornerGrip");
  let preferredW = 520;
  let lastTick = {
    speedBps: 0,
    activeCount: 0,
    queuedCount: 0,
    leadPercent: 0,
    leadTitle: null,
    leadEtaSecs: null,
  };

  root.innerHTML = `
    <div class="cmp-pod" id="cmpPod">
      <!-- Top Drag Bar & Window Controls -->
      <header class="cmp-topbar" data-tauri-drag-region>
        <div class="cmp-brand-row">
          <span class="brand-model">YT STUDIO</span>
          <span class="tag-pill" id="cmpRecipePill">1080P · MP4</span>
        </div>
        <div class="cmp-win-btns">
          <button type="button" id="btnPinCompact" class="icon-btn active" title="Pinned (Always on Top)">
            <svg class="pin-svg" width="11" height="11" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
              <path d="M9.5 2.5L13.5 6.5L11 9L11.5 11.5L9.5 13.5L6.5 10.5L2.5 13.5L5.5 9.5L2.5 6.5L4.5 4.5L7 5L9.5 2.5Z" />
            </svg>
          </button>
          <button type="button" id="btnExpand" class="icon-btn" title="Expand to Full Console (C)">
            <svg width="11" height="11" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">
              <path d="M9.5 6.5L13.5 2.5M10 2.5H13.5V6" />
              <path d="M6.5 9.5L2.5 13.5M6 13.5H2.5V10" />
            </svg>
          </button>
          <button type="button" id="btnCloseCompact" class="icon-btn close-btn" title="Hide to Tray">
            <svg width="11" height="11" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round">
              <path d="M3.5 3.5L12.5 12.5M12.5 3.5L3.5 12.5" />
            </svg>
          </button>
        </div>
      </header>

      <!-- URL Paste / Drop Box -->
      <div class="cmp-intake-row">
        <input type="text" id="cmpUrlInput" class="studio-input cmp-url-input" placeholder="Paste YouTube, Spotify, Apple Music, TikTok, SoundCloud..." />
        <button type="button" class="action-btn sm" id="cmpBtnPaste" title="Paste from Clipboard">PASTE</button>
        <button type="button" class="action-btn sm" id="cmpBtnInspect" title="Inspect Track, Video, or Playlist">INSPECT</button>
        <button type="button" class="action-btn sm primary" id="cmpBtnDownload" title="Download with current style &amp; quality">DOWNLOAD</button>
      </div>

      <!-- Compact Style & Quality Controls -->
      <div class="cmp-controls-row">
        <div class="seg-group" id="cmpStyleSeg">
          <button type="button" class="seg-btn" data-cstyle="video_audio">VID+AUD</button>
          <button type="button" class="seg-btn" data-cstyle="audio_only">AUDIO</button>
          <button type="button" class="seg-btn" data-cstyle="video_only">VIDEO</button>
        </div>
        <button type="button" class="action-btn sm cmp-pick-btn" id="cmpQualBtn" title="Select Resolution / Format">1080P</button>
        <button type="button" class="action-btn sm cmp-pick-btn" id="cmpCodecBtn" title="Select Container / Codec / Bitrate">MP4 · H.264</button>
        <button type="button" class="action-btn sm" id="cmpFolderBtn" title="Open Downloads Folder" style="margin-left:auto;padding:4px 7px">
          <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
            <path d="M2 4.5C2 3.7 2.7 3 3.5 3h3l1.4 1.5h4.6c.8 0 1.5.7 1.5 1.5v5.5c0 .8-.7 1.5-1.5 1.5h-9c-.8 0-1.5-.7-1.5-1.5V4.5Z" />
          </svg>
        </button>
      </div>

      <!-- Inline Inspect Preview / Active Download Card -->
      <div class="cmp-stage" id="cmpStage"></div>

      <!-- Full-Width Live Download Speed Graph -->
      <div class="cmp-speed-card">
        <div class="cmp-speed-head">
          <span class="micro-label">DOWNLOAD SPEED</span>
          <span class="dock-wave-val" id="cmpSpeedVal">IDLE</span>
        </div>
        <div class="cmp-wave-slot" id="cmpWaveSlot"></div>
      </div>
    </div>
  `;

  const pod = root.querySelector("#cmpPod");
  const recipePill = root.querySelector("#cmpRecipePill");
  const urlInput = root.querySelector("#cmpUrlInput");
  const btnPaste = root.querySelector("#cmpBtnPaste");
  const btnInspect = root.querySelector("#cmpBtnInspect");
  const btnDownload = root.querySelector("#cmpBtnDownload");
  const qualBtn = root.querySelector("#cmpQualBtn");
  const codecBtn = root.querySelector("#cmpCodecBtn");
  const folderBtn = root.querySelector("#cmpFolderBtn");
  const stageEl = root.querySelector("#cmpStage");
  const speedVal = root.querySelector("#cmpSpeedVal");
  const wave = createSpeedWave(root.querySelector("#cmpWaveSlot"));

  urlInput.addEventListener("input", () => {
    store.setUrlInput(urlInput.value);
  });

  urlInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      runCompactInspect();
    }
  });

  async function runCompactInspect() {
    const val = urlInput.value.trim();
    if (!val) {
      actions.toast("Paste a media URL first", true);
      return;
    }
    store.setUrlInput(val);
    const urls = extractUrls(val);
    if (urls.length > 1) {
      renderStage();
      actions.toast(`Batch ready: ${urls.length} URLs — click DOWNLOAD`);
      return;
    }
    const plat = detectPlatform(urls[0] || val);
    const canInspectWithoutEngine = plat?.id === "spotify" || plat?.id === "apple_music";
    if (!store.engineStatus?.ready && !canInspectWithoutEngine) {
      actions.toast("Install yt-dlp engine in Full Console first", true);
      return;
    }
    await store.inspectUrl(val);
  }

  btnPaste.addEventListener("click", async () => {
    const txt = await actions.readClipboard();
    if (!txt) {
      actions.toast("Clipboard is empty", true);
      return;
    }
    urlInput.value = txt.trim();
    store.setUrlInput(urlInput.value);
    const urls = extractUrls(urlInput.value);
    const plat = urls.length === 1 ? detectPlatform(urls[0]) : null;
    const canInspectWithoutEngine = plat?.id === "spotify" || plat?.id === "apple_music";
    if (urls.length === 1 && (store.engineStatus?.ready || canInspectWithoutEngine)) {
      runCompactInspect();
    } else if (urls.length > 1) {
      actions.toast(`Batch ready: ${urls.length} URLs`);
      renderStage();
    }
  });

  btnInspect.addEventListener("click", runCompactInspect);

  btnDownload.addEventListener("click", async () => {
    store.setUrlInput(urlInput.value.trim());
    if (!store.engineStatus?.ready) {
      actions.toast("Install yt-dlp engine in Full Console first", true);
      return;
    }
    try {
      const n = await store.enqueueCurrentSelection();
      actions.toast(`Queued ${n} download${n === 1 ? "" : "s"}`);
      urlInput.value = "";
      store.setUrlInput("");
      store.setInspected(null, null);
      renderStage();
    } catch (err) {
      actions.toast(err.message || String(err), true);
    }
  });

  root.querySelectorAll("[data-cstyle]").forEach((btn) => {
    btn.addEventListener("click", () => store.updateOptions({ style: btn.dataset.cstyle }));
  });

  qualBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    if (store.options.style === "audio_only") {
      openCustomMenu(
        qualBtn,
        [
          { value: "mp3", name: "MP3 · Universal" },
          { value: "flac", name: "FLAC · Lossless" },
          { value: "wav", name: "WAV · Uncompressed" },
          { value: "m4a", name: "M4A · AAC" },
          { value: "opus", name: "Opus · Transparent" },
        ],
        store.options.container,
        (val) => store.updateOptions({ container: val })
      );
    } else {
      openCustomMenu(
        qualBtn,
        [
          { value: "best", name: "Best Available" },
          { value: "2160", name: "4K · 2160p" },
          { value: "1440", name: "2K · 1440p" },
          { value: "1080", name: "1080p Full HD" },
          { value: "720", name: "720p HD" },
          { value: "480", name: "480p SD" },
          { value: "360", name: "360p Compact" },
        ],
        store.options.qualityPreset,
        (val) => store.updateOptions({ qualityPreset: val, codecProfile: "universal_h264" })
      );
    }
  });

  codecBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    if (store.options.style === "audio_only") {
      openCustomMenu(
        codecBtn,
        [
          { value: "320K", name: "320 kbps" },
          { value: "256K", name: "256 kbps" },
          { value: "192K", name: "192 kbps" },
          { value: "128K", name: "128 kbps" },
          { value: "0", name: "Best VBR" },
        ],
        store.options.audioBitrate,
        (val) => store.updateOptions({ audioBitrate: val })
      );
    } else {
      openCustomMenu(
        codecBtn,
        [
          { value: "mp4:universal_h264", name: "MP4 · H.264 Universal" },
          { value: "mp4:best_modern", name: "MP4 · Best AV1/VP9" },
          { value: "mkv:best_modern", name: "MKV · Best AV1/VP9" },
          { value: "webm:best_modern", name: "WebM · VP9/Opus" },
        ],
        `${store.options.container}:${store.options.codecProfile}`,
        (val) => {
          const [container, codecProfile] = val.split(":");
          store.updateOptions({ container, codecProfile });
        }
      );
    }
  });

  folderBtn.addEventListener("click", () => {
    actions.openOutputFolder(store.options.outputDir);
  });

  // Drag-and-drop direct onto compact pod
  pod.addEventListener("dragover", (e) => {
    e.preventDefault();
    pod.classList.add("drag-hot");
  });
  pod.addEventListener("dragleave", () => pod.classList.remove("drag-hot"));
  pod.addEventListener("drop", async (e) => {
    e.preventDefault();
    pod.classList.remove("drag-hot");
    const raw = e.dataTransfer?.getData("text/uri-list") || e.dataTransfer?.getData("text/plain") || "";
    const urls = extractUrls(raw);
    if (!urls.length) return;
    urlInput.value = urls[0];
    store.setUrlInput(urls.join("\n"));
    const plat = urls.length === 1 ? detectPlatform(urls[0]) : null;
    const canInspectWithoutEngine = plat?.id === "spotify" || plat?.id === "apple_music";
    if (urls.length === 1 && (store.engineStatus?.ready || canInspectWithoutEngine)) {
      runCompactInspect();
    } else if (store.engineStatus?.ready) {
      await actions.enqueueUrls(urls, store.options);
      actions.toast(`Queued ${urls.length} dropped URLs`);
      urlInput.value = "";
      store.setUrlInput("");
    }
  });

  // Corner proportional resize grip
  cornerGrip?.addEventListener("pointerdown", (downEvt) => {
    downEvt.preventDefault();
    downEvt.stopPropagation();
    cornerGrip.classList.add("resizing");
    const startX = downEvt.screenX;
    const startW = window.innerWidth;
    let latestW = startW;

    const onMove = (ev) => {
      const nextW = Math.max(460, Math.min(740, Math.round(startW + (ev.screenX - startX))));
      if (nextW !== latestW) {
        latestW = nextW;
        preferredW = nextW;
        actions.resizeCompact(nextW);
      }
    };
    const onUp = () => {
      cornerGrip.classList.remove("resizing");
      store.saveUiPref("compactWidth", preferredW);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  });

  function syncControls() {
    const o = store.options;
    const isAudio = o.style === "audio_only";
    const isVidOnly = o.style === "video_only";

    pod.classList.remove("style-video-audio", "style-audio-only", "style-video-only");
    if (isAudio) {
      pod.classList.add("style-audio-only");
      wave.setAccent("#2dd4bf");
    } else if (isVidOnly) {
      pod.classList.add("style-video-only");
      wave.setAccent("#a832f5");
    } else {
      pod.classList.add("style-video-audio");
      wave.setAccent("#ec2f8c");
    }

    root.querySelectorAll("[data-cstyle]").forEach((b) => {
      b.classList.toggle("active", b.dataset.cstyle === o.style);
    });

    recipePill.textContent = store.getSummaryBadge();
    if (isAudio) {
      qualBtn.textContent = String(o.container || "mp3").toUpperCase();
      const lossless = o.container === "flac" || o.container === "wav";
      codecBtn.textContent = lossless ? "LOSSLESS" : o.audioBitrate === "0" ? "BEST VBR" : o.audioBitrate;
    } else {
      qualBtn.textContent = o.qualityPreset === "best" ? "BEST" : `${o.qualityPreset}P`;
      codecBtn.textContent = `${String(o.container || "mp4").toUpperCase()} · ${o.codecProfile === "universal_h264" ? "H.264" : "AV1/VP9"}`;
    }
  }

  function renderStage() {
    btnInspect.disabled = store.inspecting;
    btnInspect.textContent = store.inspecting ? "..." : "INSPECT";

    if (store.urlInput && document.activeElement !== urlInput && urlInput.value !== store.urlInput) {
      urlInput.value = store.urlInput;
    }

    // 1. Inspecting state
    if (store.inspecting) {
      stageEl.innerHTML = `
        <div class="cmp-info-box">
          <div class="cmp-info-title">Inspecting media URL...</div>
          <div class="cmp-info-sub">Fetching title, available resolutions, codecs &amp; streams</div>
        </div>
      `;
      return;
    }

    // 2. Inspect error
    if (store.inspectError) {
      stageEl.innerHTML = `
        <div class="cmp-info-box" style="border-color:rgba(255,90,82,0.4)">
          <div style="min-width:0;flex:1">
            <div class="cmp-info-title" style="color:#fca5a5">Inspect Failed</div>
            <div class="cmp-info-sub">${esc(store.inspectError)}</div>
          </div>
          <button type="button" class="action-btn sm" id="cmpDismissErr">✕</button>
        </div>
      `;
      stageEl.querySelector("#cmpDismissErr")?.addEventListener("click", () => {
        store.setInspected(null, null);
      });
      return;
    }

    // 3. Inspected Media (Video or Playlist)
    const m = store.inspected;
    if (m) {
      if (m.kind === "playlist") {
        const count = m.entries?.length || 0;
        stageEl.innerHTML = `
          <div class="cmp-inspect-card">
            <div style="min-width:0;flex:1;display:flex;flex-direction:column;gap:4px">
              <div style="display:flex;align-items:center;gap:6px">
                <span class="tag-pill accent-purple">PLAYLIST · ${count}</span>
                <span class="cmp-info-title">${esc(m.title)}</span>
              </div>
              <div class="cmp-info-sub">${esc(m.uploader)} · Click Download to queue all ${count}, or Expand to pick individual videos</div>
            </div>
            <button type="button" class="action-btn sm" id="cmpClearInsp">✕</button>
          </div>
        `;
      } else {
        const maxH = m.availableHeights?.[0];
        const has60 = (m.videoStreams || []).some((s) => (s.fps || 0) >= 50);
        const hasHdr = (m.videoStreams || []).some((s) => s.isHdr);
        const plat = detectPlatform(m.url);
        stageEl.innerHTML = `
          <div class="cmp-inspect-card">
            <div class="cmp-thumb">
              ${m.thumbnail ? `<img src="${esc(m.thumbnail)}" alt="" />` : ""}
              ${m.duration ? `<span class="cmp-dur">${formatDuration(m.duration)}</span>` : ""}
            </div>
            <div style="min-width:0;flex:1;display:flex;flex-direction:column;gap:3px">
              <div class="cmp-info-title" title="${esc(m.title)}">${esc(m.title)}</div>
              <div class="cmp-info-sub">${esc(m.uploader)}</div>
              <div style="display:flex;flex-wrap:wrap;gap:4px;margin-top:2px">
                ${plat ? `<span class="tag-pill ${plat.badgeClass}">${esc(plat.label)}</span>` : ""}
                ${maxH ? `<span class="tag-pill accent-pink">MAX ${maxH}p</span>` : ""}
                ${has60 ? `<span class="tag-pill accent-teal">60FPS</span>` : ""}
                ${hasHdr ? `<span class="tag-pill accent-amber">HDR</span>` : ""}
                ${m.chapters?.length ? `<span class="tag-pill">${m.chapters.length} CH</span>` : ""}
              </div>
            </div>
            <button type="button" class="action-btn sm" id="cmpClearInsp" title="Clear Preview">✕</button>
          </div>
        `;
      }
      stageEl.querySelector("#cmpClearInsp")?.addEventListener("click", () => {
        store.setInspected(null, null);
      });
      return;
    }

    // 4. Active download progress in compact view
    const activeJob = (store.queue.jobs || []).find((j) =>
      ["fetching", "downloading", "muxing", "post_processing"].includes(j.status)
    );
    if (activeJob) {
      const pct = Math.max(0, Math.min(100, Number(activeJob.percent) || 0));
      stageEl.innerHTML = `
        <div class="cmp-active-box">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px">
            <span class="cmp-info-title" title="${esc(activeJob.title)}">${esc(activeJob.title)}</span>
            <span class="tag-pill accent-pink">${esc(activeJob.phaseLabel || "ACTIVE")}</span>
          </div>
          <div class="job-progress-track">
            <div class="job-progress-fill is-active" style="width:${pct.toFixed(1)}%"></div>
          </div>
          <div style="display:flex;align-items:center;justify-content:space-between;font-family:var(--font-mono);font-size:9.5px;color:var(--text-secondary)">
            <span>${pct.toFixed(1)}%${activeJob.etaSecs != null ? ` · ETA ${formatEta(activeJob.etaSecs)}` : ""}</span>
            <button type="button" class="action-btn sm" id="cmpPauseActive" style="padding:2px 7px;font-size:8.5px">PAUSE</button>
          </div>
        </div>
      `;
      stageEl.querySelector("#cmpPauseActive")?.addEventListener("click", () => {
        actions.pauseJob(activeJob.id);
      });
      return;
    }

    // 5. Batch ready hint or Idle hint
    const batchUrls = extractUrls(store.urlInput);
    if (batchUrls.length > 1) {
      stageEl.innerHTML = `
        <div class="cmp-info-box">
          <div style="min-width:0;flex:1">
            <div class="cmp-info-title">Batch Ready · ${batchUrls.length} URLs</div>
            <div class="cmp-info-sub">Click DOWNLOAD to queue all ${batchUrls.length} items with current settings</div>
          </div>
          <button type="button" class="action-btn sm" id="cmpClearBatch">✕</button>
        </div>
      `;
      stageEl.querySelector("#cmpClearBatch")?.addEventListener("click", () => {
        urlInput.value = "";
        store.setUrlInput("");
        renderStage();
      });
      return;
    }

    const queuedCount = store.queue.queuedCount || 0;
    stageEl.innerHTML = `
      <div class="cmp-info-box">
        <div style="min-width:0;flex:1">
          <div class="cmp-info-title">${store.engineStatus?.ready ? "Ready to Capture" : "Engine Setup Needed"}</div>
          <div class="cmp-info-sub">${
            queuedCount > 0
              ? `${queuedCount} item${queuedCount === 1 ? "" : "s"} queued`
              : "Paste or drop any link (YouTube, Spotify, Apple Music, TikTok, SoundCloud...)"
          }</div>
        </div>
      </div>
    `;
  }

  function updateThroughput(tick) {
    lastTick = tick || lastTick;
    const bps = lastTick.speedBps || 0;
    wave.pushSpeed(bps);
    if (lastTick.activeCount > 0) {
      const sp = bps > 0 ? formatSpeed(bps) : `${lastTick.activeCount} ACTIVE`;
      const qTxt = lastTick.queuedCount > 0 ? ` · +${lastTick.queuedCount}` : "";
      speedVal.textContent = `${sp}${qTxt}`;
    } else {
      speedVal.textContent = "IDLE";
    }
  }

  store.on("options", syncControls);
  store.on("inspected", renderStage);
  store.on("inspecting", renderStage);
  store.on("queue", renderStage);
  store.on("engine", renderStage);
  store.on("hydrated", () => {
    const savedW = Number(store.getUiPref("compactWidth", 520));
    if (Number.isFinite(savedW)) preferredW = Math.max(460, Math.min(740, savedW));
    syncControls();
    renderStage();
  });

  syncControls();
  renderStage();

  return {
    syncScale: () => wave.draw(),
    updateThroughput,
    getPreferredWidth: () => preferredW,
    loadUrls(urls) {
      if (!urls?.length) return;
      urlInput.value = urls.join("\n");
      store.setUrlInput(urlInput.value);
      const plat = urls.length === 1 ? detectPlatform(urls[0]) : null;
      const canInspectWithoutEngine = plat?.id === "spotify" || plat?.id === "apple_music";
      if (urls.length === 1 && (store.engineStatus?.ready || canInspectWithoutEngine)) {
        runCompactInspect();
      } else {
        renderStage();
        if (urls.length > 1) actions.toast(`Batch ready: ${urls.length} URLs`);
      }
    },
  };
}
