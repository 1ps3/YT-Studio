// History View: Searchable log of completed & failed downloads

import { formatBytes, detectPlatform } from "../store.js";

function esc(s) {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function fmtDate(epochSec) {
  if (!epochSec) return "";
  try {
    return new Date(epochSec * 1000).toLocaleString(undefined, {
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return "";
  }
}

export function createHistoryView(container, store, actions) {
  let filterKind = "all"; // all | video | audio | failed
  let searchText = "";

  function render() {
    const all = store.history || [];
    const q = searchText.trim().toLowerCase();
    const filtered = all.filter((item) => {
      if (filterKind === "video" && item.style === "audio_only") return false;
      if (filterKind === "audio" && item.style !== "audio_only") return false;
      if (filterKind === "failed" && item.status !== "failed") return false;
      if (q) {
        const hay = `${item.title || ""} ${item.uploader || ""} ${item.qualityLabel || ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    container.innerHTML = `
      <div class="view-header">
        <div>
          <h2 class="view-title">History</h2>
          <p class="view-subtitle">${all.length} recorded session item${all.length === 1 ? "" : "s"}</p>
        </div>
        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
          <input type="search" id="histSearch" class="studio-input" style="width:190px;padding:5px 10px;font-size:11px" placeholder="Search title or channel..." value="${esc(searchText)}" />
          <div class="seg-group">
            <button type="button" class="seg-btn ${filterKind === "all" ? "active" : ""}" data-hf="all">ALL</button>
            <button type="button" class="seg-btn ${filterKind === "video" ? "active" : ""}" data-hf="video">VIDEO</button>
            <button type="button" class="seg-btn ${filterKind === "audio" ? "active" : ""}" data-hf="audio">AUDIO</button>
            <button type="button" class="seg-btn ${filterKind === "failed" ? "active" : ""}" data-hf="failed">FAILED</button>
          </div>
          <button type="button" class="action-btn sm danger" id="btnHistClear" ${all.length === 0 ? "disabled" : ""}>CLEAR</button>
        </div>
      </div>

      ${
        filtered.length === 0
          ? `
        <div class="empty-state">
          <span class="tag-pill">HISTORY</span>
          <h3>${all.length === 0 ? "No Completed Downloads Yet" : "No Matching Entries"}</h3>
          <p>${all.length === 0 ? "Finished downloads will be logged here with direct file playback, folder reveal, and one-click re-queue." : "Try clearing your search or filter pill."}</p>
        </div>
      `
          : `
        <div class="history-list">
          ${filtered
            .map((h, idx) => {
              const plat = detectPlatform(h.url);
              return `
            <div class="job-card status-${esc(h.status)}">
              <div class="job-thumb">
                ${
                  h.thumbnail
                    ? `<img src="${esc(h.thumbnail)}" alt="" />`
                    : `<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><circle cx="8" cy="8" r="5.5"/><path d="M6.8 5.8L10.4 8L6.8 10.2V5.8Z"/></svg>`
                }
              </div>
              <div class="job-main">
                <div class="job-top">
                  <span class="job-title" title="${esc(h.title)}">${esc(h.title)}</span>
                  <div style="display:flex;align-items:center;gap:5px;flex-shrink:0">
                    ${plat ? `<span class="tag-pill ${plat.badgeClass}">${esc(plat.label)}</span>` : ""}
                    <span class="tag-pill ${h.style === "audio_only" ? "accent-teal" : "accent-pink"}">${esc(h.qualityLabel)}</span>
                    <span class="tag-pill ${h.status === "completed" ? "accent-ok" : "accent-danger"}">${h.status === "completed" ? "DONE" : "FAILED"}</span>
                  </div>
                </div>
                <div class="job-telemetry">
                  <span>${esc(h.uploader || plat?.label || "Web Media")} · ${fmtDate(h.completedAt)}</span>
                  <span>${h.fileSizeBytes ? formatBytes(h.fileSizeBytes) : ""}</span>
                </div>
                ${h.error ? `<div class="job-error-text">${esc(h.error)}</div>` : ""}
              </div>
              <div class="job-actions">
                ${
                  h.status === "completed" && h.outputPath
                    ? `
                      <button type="button" class="action-btn sm primary" data-hact="open" data-path="${esc(h.outputPath)}">OPEN</button>
                      <button type="button" class="action-btn sm" data-hact="reveal" data-path="${esc(h.outputPath)}">FOLDER</button>
                    `
                    : ""
                }
                <button type="button" class="action-btn sm" data-hact="copy" data-url="${esc(h.url)}" title="Copy source URL">LINK</button>
                <button type="button" class="action-btn sm" data-hact="requeue" data-hidx="${idx}" title="Queue again with same settings">RE-QUEUE</button>
                <button type="button" class="action-btn sm" data-hact="delete" data-hid="${esc(h.id)}" title="Remove from History">✕</button>
              </div>
            </div>
          `;
            })
            .join("")}
        </div>
      `
      }
    `;

    const searchInput = container.querySelector("#histSearch");
    searchInput?.addEventListener("input", (ev) => {
      searchText = ev.target.value;
      render();
      const el = container.querySelector("#histSearch");
      if (el) {
        el.focus();
        el.setSelectionRange(searchText.length, searchText.length);
      }
    });

    container.querySelectorAll("[data-hf]").forEach((btn) => {
      btn.addEventListener("click", () => {
        filterKind = btn.dataset.hf;
        render();
      });
    });

    container.querySelector("#btnHistClear")?.addEventListener("click", () => {
      actions.clearHistory();
    });

    container.querySelectorAll("[data-hact]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const act = btn.dataset.hact;
        if (act === "open") actions.openFile(btn.dataset.path);
        else if (act === "reveal") actions.revealInFolder(btn.dataset.path);
        else if (act === "copy") actions.copyText(btn.dataset.url);
        else if (act === "delete") actions.removeHistoryItem(btn.dataset.hid);
        else if (act === "requeue") {
          const item = filtered[Number(btn.dataset.hidx)];
          if (!item) return;
          await actions.enqueueRawItems([
            {
              url: item.url,
              title: item.title,
              uploader: item.uploader,
              thumbnail: item.thumbnail,
              duration: item.duration,
              options: item.options || store.options,
            },
          ]);
          actions.toast(`Re-queued "${item.title}"`);
          store.setActiveTab("queue");
        }
      });
    });
  }

  store.on("history", render);
  store.on("hydrated", render);
  render();
}
