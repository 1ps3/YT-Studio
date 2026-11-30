// Compact Floating Drop-Pod (Direct Stealth Obsidian faceplate sibling of iD2 Compact Mode)

import { openCustomMenu } from "../components/select.js";
import { formatSpeed, formatEta, extractUrls } from "../store.js";

const NATIVE_W = 512;
const NATIVE_H = 310;
const RATIO = NATIVE_W / NATIVE_H;

const LED_MARKS = [
  { mbps: 80, label: "80" },
  { mbps: 40, label: "40" },
  { mbps: 20, label: "20" },
  { mbps: 10, label: "10" },
  { mbps: 5, label: "5" },
  { mbps: 2, label: "2" },
  { mbps: 1, label: "1" },
  { mbps: 0.2, label: "·" },
];

export function createCompactWidget(container, store, actions) {
  const scaler = container.querySelector("#compactScaler");
  const cornerGrip = container.querySelector("#compactCornerGrip");
  let preferredW = 440;
  let lastTick = { speedBps: 0, activeCount: 0, queuedCount: 0, leadPercent: 0, leadTitle: null, leadEtaSecs: null };

  scaler.innerHTML = `
    <div class="compact-hw-unit" id="compactUnit" data-tauri-drag-region>
      <div class="compact-left-col">
        <div class="hw-btn-well hw-btn-well-pill">
          <button type="button" class="hw-btn hw-btn-pill" id="cmpStyleBtn" title="Change Download Style">VID + AUD</button>
        </div>
        <div class="hw-btn-well hw-btn-well-pill">
          <button type="button" class="hw-btn hw-btn-pill" id="cmpQualBtn" title="Change Quality / Format">1080P · MP4</button>
        </div>
        <div class="hw-btn-well hw-btn-well-pill">
          <button type="button" class="hw-btn hw-btn-pill" id="cmpCodecBtn" title="Toggle Codec / Bitrate">H.264</button>
        </div>
      </div>

      <div class="compact-dial-wrap">
        <svg id="cmpDialSvg" width="220" height="220" viewBox="0 0 220 220" style="cursor:pointer" title="Click to Paste &amp; Download, or Drop any YouTube URL here">
          <defs>
            <linearGradient id="cmpKnobGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stop-color="#222229" />
              <stop offset="55%" stop-color="#15151a" />
              <stop offset="100%" stop-color="#0d0d11" />
            </linearGradient>
          </defs>
          <!-- Outer recessed ring -->
          <circle cx="110" cy="110" r="98" fill="#09090d" stroke="rgba(255,255,255,0.08)" stroke-width="1.2" />
          <!-- Progress track background -->
          <circle cx="110" cy="110" r="88" fill="none" stroke="#202028" stroke-width="6.5" />
          <!-- Active progress arc -->
          <circle id="cmpArcActive" cx="110" cy="110" r="88" fill="none" stroke="#ec2f8c" stroke-width="6.5" stroke-linecap="round"
                  stroke-dasharray="552.92" stroke-dashoffset="552.92" transform="rotate(-90 110 110)"
                  style="transition:stroke-dashoffset 160ms linear, stroke 180ms ease" />
          <!-- Machined inner dial body -->
          <circle cx="110" cy="110" r="76" fill="url(#cmpKnobGrad)" stroke="#08080b" stroke-width="2.5" />
          <circle cx="110" cy="110" r="74.5" fill="none" stroke="rgba(255,255,255,0.09)" stroke-width="1" />

          <!-- Center readout -->
          <text id="cmpDialTop" x="110" y="84" text-anchor="middle" fill="#8b8b98" font-family="Inter, sans-serif" font-size="8.5" font-weight="700" letter-spacing="2">YT STUDIO</text>
          <text id="cmpDialMain" x="110" y="121" text-anchor="middle" fill="#f4f4f8" font-family="Space Grotesk, sans-serif" font-size="28" font-weight="700" letter-spacing="-0.8">PASTE</text>
          <text id="cmpDialSub" x="110" y="143" text-anchor="middle" fill="#8e8e9c" font-family="JetBrains Mono, monospace" font-size="9.5" font-weight="600">DROP OR CLICK</text>
        </svg>
      </div>

      <div class="compact-right-col">
        <div class="compact-right-btns">
          <div class="hw-btn-well">
            <button type="button" class="hw-btn hw-btn-circle" id="cmpPasteBtn" title="Paste Clipboard URL &amp; Download">
              <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">
                <path d="M8 2.5v7.5m0 0l-3-3m3 3l3-3M3 13h10" />
              </svg>
            </button>
          </div>
          <div class="hw-btn-well">
            <button type="button" class="hw-btn hw-btn-circle" id="cmpPauseBtn" title="Pause / Resume All Active Downloads">
              <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round">
                <line x1="5.5" y1="3.5" x2="5.5" y2="12.5" />
                <line x1="10.5" y1="3.5" x2="10.5" y2="12.5" />
              </svg>
            </button>
          </div>
          <div class="hw-btn-well">
            <button type="button" class="hw-btn hw-btn-circle" id="cmpFolderBtn" title="Open Downloads Folder">
              <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
                <path d="M2 4.5C2 3.7 2.7 3 3.5 3h3l1.4 1.5h4.6c.8 0 1.5.7 1.5 1.5v5.5c0 .8-.7 1.5-1.5 1.5h-9c-.8 0-1.5-.7-1.5-1.5V4.5Z" />
              </svg>
            </button>
          </div>
        </div>

        <div class="hw-meter-capsule" title="Live Throughput (MB/s)">
          <div class="hw-meter-rows" id="cmpLedRows">
            ${LED_MARKS.map(
              (m, i) => `
              <div class="hw-meter-row">
                <span class="hw-meter-seg" data-seg-l="${i}"></span>
                <span class="hw-meter-lbl">${m.label}</span>
                <span class="hw-meter-seg" data-seg-r="${i}"></span>
              </div>
            `
            ).join("")}
          </div>
          <span class="hw-meter-tag" id="cmpMeterTag">MB/S</span>
        </div>
      </div>
    </div>
  `;

  const unit = scaler.querySelector("#compactUnit");
  const styleBtn = scaler.querySelector("#cmpStyleBtn");
  const qualBtn = scaler.querySelector("#cmpQualBtn");
  const codecBtn = scaler.querySelector("#cmpCodecBtn");
  const dialSvg = scaler.querySelector("#cmpDialSvg");
  const arcActive = scaler.querySelector("#cmpArcActive");
  const dialTop = scaler.querySelector("#cmpDialTop");
  const dialMain = scaler.querySelector("#cmpDialMain");
  const dialSub = scaler.querySelector("#cmpDialSub");
  const pasteBtn = scaler.querySelector("#cmpPasteBtn");
  const pauseBtn = scaler.querySelector("#cmpPauseBtn");
  const folderBtn = scaler.querySelector("#cmpFolderBtn");
  const meterTag = scaler.querySelector("#cmpMeterTag");

  const CIRC = 2 * Math.PI * 88;

  async function triggerPasteDownload() {
    if (!store.engineStatus?.ready) {
      actions.toast("Open Full Console to install yt-dlp engine first", true);
      return;
    }
    try {
      const n = await actions.pasteAndQuickDownload(store.options);
      actions.toast(`Queued ${n} URL${n === 1 ? "" : "s"} from clipboard`);
    } catch (err) {
      actions.toast(String(err), true);
    }
  }

  dialSvg.addEventListener("click", (e) => {
    e.stopPropagation();
    triggerPasteDownload();
  });
  pasteBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    triggerPasteDownload();
  });
  pauseBtn.addEventListener("click", async (e) => {
    e.stopPropagation();
    if (store.queue.activeCount > 0) {
      await actions.pauseAll();
      actions.toast("Paused active downloads");
    } else {
      await actions.resumeAll();
      actions.toast("Resumed paused downloads");
    }
  });
  folderBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    actions.openOutputFolder(store.options.outputDir);
  });

  // Drag-and-drop direct onto compact pod
  unit.addEventListener("dragover", (e) => {
    e.preventDefault();
    unit.classList.add("drag-hot");
  });
  unit.addEventListener("dragleave", () => unit.classList.remove("drag-hot"));
  unit.addEventListener("drop", async (e) => {
    e.preventDefault();
    unit.classList.remove("drag-hot");
    const raw = e.dataTransfer?.getData("text/uri-list") || e.dataTransfer?.getData("text/plain") || "";
    const urls = extractUrls(raw);
    if (!urls.length) return;
    await actions.enqueueUrls(urls, store.options);
    actions.toast(`Queued ${urls.length} dropped URL${urls.length === 1 ? "" : "s"}`);
  });

  styleBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    openCustomMenu(
      styleBtn,
      [
        { value: "video_audio", name: "Video + Audio" },
        { value: "audio_only", name: "Audio Only" },
        { value: "video_only", name: "Video Only (Muted)" },
      ],
      store.options.style,
      (val) => store.updateOptions({ style: val })
    );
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

  // Corner-only proportional resize grip
  cornerGrip?.addEventListener("pointerdown", (downEvt) => {
    downEvt.preventDefault();
    downEvt.stopPropagation();
    cornerGrip.classList.add("resizing");
    const startX = downEvt.screenX;
    const startW = window.innerWidth;
    let latestW = startW;

    const onMove = (ev) => {
      const nextW = Math.max(320, Math.min(620, Math.round(startW + (ev.screenX - startX))));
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

  function syncButtons() {
    const o = store.options;
    const isAudio = o.style === "audio_only";
    const isVidOnly = o.style === "video_only";

    styleBtn.className = `hw-btn hw-btn-pill ${isAudio ? "is-teal" : isVidOnly ? "is-purple" : "is-pink"}`;
    styleBtn.textContent = isAudio ? "AUDIO ONLY" : isVidOnly ? "VIDEO ONLY" : "VID + AUD";

    const accent = isAudio ? "#2dd4bf" : isVidOnly ? "#a832f5" : "#ec2f8c";
    arcActive.setAttribute("stroke", accent);
    unit.style.setProperty(
      "--unit-glow",
      isAudio ? "rgba(45,212,191,0.16)" : isVidOnly ? "rgba(168,50,245,0.16)" : "rgba(236,47,140,0.15)"
    );

    if (isAudio) {
      qualBtn.textContent = String(o.container || "mp3").toUpperCase();
      const lossless = o.container === "flac" || o.container === "wav";
      codecBtn.textContent = lossless ? "LOSSLESS" : o.audioBitrate === "0" ? "BEST VBR" : o.audioBitrate;
    } else {
      const q = o.qualityPreset === "best" ? "BEST" : `${o.qualityPreset}P`;
      qualBtn.textContent = `${q} · ${String(o.container || "mp4").toUpperCase()}`;
      codecBtn.textContent = o.codecProfile === "universal_h264" ? "H.264" : "AV1 / VP9";
    }
  }

  function updateVisuals(tick) {
    lastTick = tick || lastTick;
    const active = lastTick.activeCount > 0;
    const pct = active ? Math.max(0, Math.min(100, lastTick.leadPercent || 0)) : 0;
    const offset = CIRC * (1 - pct / 100);
    arcActive.setAttribute("stroke-dashoffset", offset.toFixed(2));

    if (active) {
      dialTop.textContent = `${lastTick.activeCount} ACTIVE${lastTick.queuedCount ? ` · +${lastTick.queuedCount}` : ""}`;
      dialMain.textContent = `${Math.round(pct)}%`;
      const sp = lastTick.speedBps > 0 ? formatSpeed(lastTick.speedBps) : "WORKING";
      const eta = lastTick.leadEtaSecs != null ? ` · ${formatEta(lastTick.leadEtaSecs)}` : "";
      dialSub.textContent = `${sp}${eta}`;
    } else {
      dialTop.textContent = store.engineStatus?.ready ? "DROP-POD READY" : "SETUP NEEDED";
      dialMain.textContent = "PASTE";
      dialSub.textContent = store.getSummaryBadge().slice(0, 18);
    }

    // Light up segmented speed LEDs (MB/s)
    const mbps = (lastTick.speedBps || 0) / (1024 * 1024);
    const ledMode = store.getUiPref("compactTheme", "white");
    LED_MARKS.forEach((m, i) => {
      const lit = active && mbps >= m.mbps;
      const segL = scaler.querySelector(`[data-seg-l="${i}"]`);
      const segR = scaler.querySelector(`[data-seg-r="${i}"]`);
      let color = "rgba(255,255,255,0.08)";
      let shadow = "none";
      if (lit) {
        if (ledMode === "mono" || ledMode === "white") {
          color = i === 0 ? "#ffffff" : "#e2e2ea";
          shadow = "0 0 6px rgba(255,255,255,0.45)";
        } else {
          color = i <= 1 ? "#ec2f8c" : i <= 3 ? "#a832f5" : "#2dd4bf";
          shadow = `0 0 6px ${color}`;
        }
      }
      if (segL) {
        segL.style.background = color;
        segL.style.boxShadow = shadow;
      }
      if (segR) {
        segR.style.background = color;
        segR.style.boxShadow = shadow;
      }
    });

    meterTag.textContent = active ? `Q:${lastTick.activeCount + lastTick.queuedCount}` : "MB/S";
  }

  function syncScale() {
    const w = container.clientWidth || preferredW;
    const h = container.clientHeight || Math.round(preferredW / RATIO);
    const scale = Math.min(w / NATIVE_W, h / NATIVE_H);
    scaler.style.transform = `scale(${scale})`;
  }

  store.on("options", () => {
    syncButtons();
    updateVisuals(lastTick);
  });
  store.on("engine", () => updateVisuals(lastTick));
  store.on("hydrated", () => {
    const savedW = Number(store.getUiPref("compactWidth", 440));
    if (Number.isFinite(savedW)) preferredW = Math.max(320, Math.min(620, savedW));
    syncButtons();
    updateVisuals(lastTick);
  });

  syncButtons();
  updateVisuals(lastTick);

  return {
    syncScale,
    updateThroughput: updateVisuals,
    getPreferredWidth: () => preferredW,
  };
}
