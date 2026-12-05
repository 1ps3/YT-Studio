// Queue View: Live concurrent downloads, progress bars, pause/resume/cancel/retry
// Header toolbar (#qConcSeg & bulk controls) is mounted once so clicking WORKERS glides smoothly
// and live 500ms progress ticks never disrupt button hover spotlights or click flashes.

import { formatBytes, formatSpeed, formatEta, detectPlatform } from "../store.js";

function esc(s) {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function styleTag(opts) {
  if (!opts) return `<span class="tag-pill">MEDIA</span>`;
  if (opts.style === "audio_only") {
    return `<span class="tag-pill accent-teal">${esc(String(opts.container || "mp3").toUpperCase())} AUDIO</span>`;
  }
  if (opts.style === "video_only") {
    return `<span class="tag-pill accent-purple">${opts.qualityPreset === "best" ? "BEST" : `${opts.qualityPreset}P`} MUTED</span>`;
  }
  const q = opts.codecProfile === "custom_stream"
    ? `ID ${opts.customVideoFormatId || "AUTO"}`
    : opts.qualityPreset === "best"
    ? "BEST"
    : `${opts.qualityPreset}P`;
  return `<span class="tag-pill accent-pink">${esc(q)} · ${esc(String(opts.container || "mp4").toUpperCase())}</span>`;
}

function phaseClass(status) {
  if (status === "completed") return "is-done";
  if (status === "failed" || status === "cancelled") return "is-error";
  if (status === "paused") return "is-paused";
  if (status === "queued") return "";
  return "is-active";
}

export function createQueueView(container, store, actions) {
  container.innerHTML = `
    <div class="view-header">
      <div>
        <h2 class="view-title">Download Queue</h2>
        <p class="view-subtitle" id="qSubtitle">0 active · 0 queued · Idle</p>
      </div>
      <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
        <div class="ctrl-cluster">
          <span class="micro-label">WORKERS</span>
          <div class="seg-group" id="qConcSeg">
            ${[1, 2, 3, 4]
              .map((n) => `<button type="button" class="seg-btn" data-conc="${n}">${n}</button>`)
              .join("")}
          </div>
        </div>
        <button type="button" class="action-btn sm" id="btnQPauseAll" disabled>PAUSE ALL</button>
        <button type="button" class="action-btn sm" id="btnQResumeAll" disabled>RESUME ALL</button>
        <button type="button" class="action-btn sm primary" id="btnQRetryFailed" hidden>RETRY FAILED</button>
        <button type="button" class="action-btn sm" id="btnQClearDone" disabled>CLEAR FINISHED</button>
      </div>
    </div>
    <div id="qListSlot"></div>
  `;

  const subtitleEl = container.querySelector("#qSubtitle");
  const concBtns = Array.from(container.querySelectorAll("[data-conc]"));
  const btnPauseAll = container.querySelector("#btnQPauseAll");
  const btnResumeAll = container.querySelector("#btnQResumeAll");
  const btnRetryFailed = container.querySelector("#btnQRetryFailed");
  const btnClearDone = container.querySelector("#btnQClearDone");
  const listSlot = container.querySelector("#qListSlot");

  concBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      const n = Number(btn.dataset.conc);
      concBtns.forEach((b) => b.classList.toggle("active", b === btn));
      actions.setMaxConcurrent(n);
    });
  });
  btnPauseAll.addEventListener("click", () => actions.pauseAll());
  btnResumeAll.addEventListener("click", () => actions.resumeAll());
  btnRetryFailed.addEventListener("click", () => actions.retryAllFailed());
  btnClearDone.addEventListener("click", () => actions.clearFinished());

  listSlot.addEventListener("click", (ev) => {
    if (ev.target?.closest?.("#btnQGoCapture")) {
      store.setActiveTab("capture");
      return;
    }
    const btn = ev.target?.closest?.("[data-jact]");
    if (!btn) return;
    const act = btn.dataset.jact;
    const id = btn.dataset.jid;
    const path = btn.dataset.path;
    if (act === "pause") actions.pauseJob(id);
    else if (act === "resume") actions.resumeJob(id);
    else if (act === "cancel" || act === "remove") actions.removeJob(id);
    else if (act === "open") actions.openFile(path);
    else if (act === "reveal") actions.revealInFolder(path);
  });

  function render() {
    const q = store.queue;
    const jobs = q.jobs || [];
    const hasActive = q.activeCount > 0;
    const hasPausable = hasActive || q.queuedCount > 0;
    const hasPaused = jobs.some((j) => j.status === "paused");
    const hasFailed = jobs.some((j) => j.status === "failed" || j.status === "cancelled");
    const hasTerminal = jobs.some((j) => ["completed", "failed", "cancelled"].includes(j.status));

    subtitleEl.textContent = `${q.activeCount} active · ${q.queuedCount} queued · ${q.aggregateSpeedBps > 0 ? formatSpeed(q.aggregateSpeedBps) : "Idle"}`;
    concBtns.forEach((b) => b.classList.toggle("active", Number(b.dataset.conc) === q.maxConcurrent));
    btnPauseAll.disabled = !hasPausable;
    btnResumeAll.disabled = !hasPaused;
    btnRetryFailed.hidden = !hasFailed;
    btnClearDone.disabled = !hasTerminal;

    if (jobs.length === 0) {
      listSlot.innerHTML = `
        <div class="empty-state">
          <span class="tag-pill">QUEUE EMPTY</span>
          <h3>No Active Downloads</h3>
          <p>Paste any YouTube, Spotify, Apple Music, SoundCloud, TikTok, Instagram, X, or Twitch link in Capture—or drag links straight onto YT Studio.</p>
          <button type="button" class="action-btn primary sm" id="btnQGoCapture" style="margin-top:8px">GO TO CAPTURE</button>
        </div>
      `;
      return;
    }

    listSlot.innerHTML = `
      <div class="queue-list">
        ${jobs
          .map((j) => {
            const pct = Math.max(0, Math.min(100, Number(j.percent) || 0));
            const isRunning = ["fetching", "downloading", "muxing", "post_processing", "queued"].includes(j.status);
            const canResume = ["paused", "failed", "cancelled"].includes(j.status);
            const isDone = j.status === "completed";
            const bytesInfo = j.totalBytes
              ? `${formatBytes(j.downloadedBytes || 0)} / ${formatBytes(j.totalBytes)}`
              : j.fileSizeBytes
              ? formatBytes(j.fileSizeBytes)
              : "";
            const plat = detectPlatform(j.url);
            return `
              <div class="job-card status-${esc(j.status)}">
                <div class="job-thumb">
                  ${
                    j.thumbnail
                      ? `<img src="${esc(j.thumbnail)}" alt="" />`
                      : `<svg width="18" height="18" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M8 2.5v7.5m0 0l-3-3m3 3l3-3M3 13h10"/></svg>`
                  }
                </div>
                <div class="job-main">
                  <div class="job-top">
                    <span class="job-title" title="${esc(j.title)}">${esc(j.title)}</span>
                    <div style="display:flex;align-items:center;gap:5px;flex-shrink:0">
                      ${plat ? `<span class="tag-pill ${plat.badgeClass}">${esc(plat.label)}</span>` : ""}
                      ${styleTag(j.options)}
                      ${j.options?.trimEnabled ? `<span class="tag-pill accent-amber">CLIP</span>` : ""}
                      <span class="tag-pill ${isDone ? "accent-ok" : j.status === "failed" ? "accent-danger" : ""}">${esc(j.phaseLabel || j.status.toUpperCase())}</span>
                    </div>
                  </div>

                  <div class="job-progress-track">
                    <div class="job-progress-fill ${phaseClass(j.status)}" style="width:${pct.toFixed(1)}%"></div>
                  </div>

                  <div class="job-telemetry">
                    <span>${pct.toFixed(1)}%${bytesInfo ? ` · ${bytesInfo}` : ""}</span>
                    <span>${
                      j.speedBps
                        ? `${formatSpeed(j.speedBps)}${j.etaSecs != null ? ` · ETA ${formatEta(j.etaSecs)}` : ""}`
                        : j.outputPath
                        ? esc(j.outputPath.split(/[\\/]/).pop())
                        : esc(j.uploader || "")
                    }</span>
                  </div>

                  ${j.error ? `<div class="job-error-text" title="${esc(j.error)}">${esc(j.error)}</div>` : ""}
                </div>

                <div class="job-actions">
                  ${
                    isRunning
                      ? `<button type="button" class="action-btn sm" data-jact="pause" data-jid="${esc(j.id)}" title="Pause (keeps .part file)">PAUSE</button>`
                      : ""
                  }
                  ${
                    canResume
                      ? `<button type="button" class="action-btn sm primary" data-jact="resume" data-jid="${esc(j.id)}" title="Resume / Retry">${j.status === "paused" ? "RESUME" : "RETRY"}</button>`
                      : ""
                  }
                  ${
                    isDone && j.outputPath
                      ? `
                        <button type="button" class="action-btn sm primary" data-jact="open" data-path="${esc(j.outputPath)}">OPEN</button>
                        <button type="button" class="action-btn sm" data-jact="reveal" data-path="${esc(j.outputPath)}">FOLDER</button>
                      `
                      : ""
                  }
                  ${
                    !isDone
                      ? `<button type="button" class="action-btn sm danger" data-jact="cancel" data-jid="${esc(j.id)}" title="Cancel &amp; Remove">✕</button>`
                      : `<button type="button" class="action-btn sm" data-jact="remove" data-jid="${esc(j.id)}" title="Dismiss from Queue">✕</button>`
                  }
                </div>
              </div>
            `;
          })
          .join("")}
      </div>
    `;
  }

  store.on("queue", render);
  store.on("hydrated", render);
  render();
}
