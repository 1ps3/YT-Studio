// Main frontend orchestrator for YT Studio
// Mirrors iD Interface's Full Console <-> Compact Floating Pod architecture

import { store, formatSpeed, extractUrls } from "./store.js";
import { applyThemeToDocument, detectPlatform } from "./themes.js";
import { checkForGithubUpdate, triggerAppUpdate } from "./updater.js";
import { initCustomSelects } from "./components/select.js";
import { initStudioMicroInteractions, syncAllSlidingPills } from "./components/micro-interactions.js";
import { createCaptureView } from "./views/capture.js";
import { createOutputDock } from "./views/output-dock.js";
import { createQueueView } from "./views/queue.js";
import { createHistoryView } from "./views/history.js";
import { createSettingsView } from "./views/settings.js";
import { createCompactWidget } from "./views/compact.js";

const { invoke } = window.__TAURI__.core;
const { listen } = window.__TAURI__.event;
const { getCurrentWindow } = window.__TAURI__.window;

const COMPACT_RATIO = 520 / 368;
const DEFAULT_COMPACT_W = 520;
const FULL_SIZE = { width: 1260, height: 770, minWidth: 1180, minHeight: 720 };

const platform = detectPlatform();
const isMacOS = platform === "macos";
document.documentElement.dataset.platform = platform;
applyThemeToDocument(isMacOS ? "liquidglass" : "obsidian");

let isFullMode = true;
let isPinnedFull = false;
let isPinnedCompact = false;
let isModeSwitching = false;
let closeModalEl = null;

const shell = document.getElementById("appShell");
const engPill = document.getElementById("engPill");
const engDot = document.getElementById("engDot");
const engLabel = document.getElementById("engLabel");
const ffPill = document.getElementById("ffPill");
const speedPill = document.getElementById("speedPill");
const updatePill = document.getElementById("updatePill");
const navQueueBadge = document.getElementById("navQueueBadge");
const btnPin = document.getElementById("btnPin");
const btnMax = document.getElementById("btnMax");
const dropOverlay = document.getElementById("dropOverlay");
const toastStack = document.getElementById("toastStack");

initCustomSelects();
initStudioMicroInteractions();

function toast(message, isError = false) {
  const el = document.createElement("div");
  el.className = `studio-toast ${isError ? "is-error" : ""}`;
  el.textContent = String(message || "");
  toastStack.appendChild(el);
  setTimeout(() => {
    el.style.opacity = "0";
    el.style.transition = "opacity 180ms ease";
    setTimeout(() => el.remove(), 200);
  }, isError ? 4200 : 2800);
}

// Shared backend action bridge
const actions = {
  toast,
  async refreshEngineStatus() {
    const st = await invoke("get_engine_status").catch(() => null);
    if (st) store.setEngineStatus(st);
  },
  async installEngine(components = []) {
    store.setEngineInstallState({
      running: true,
      component: components[0] || "all",
      stage: "downloading",
      percent: 0,
      message: "Starting engine download...",
    });
    try {
      const st = await invoke("install_engine", { components });
      store.setEngineStatus(st);
      toast("Engine installed & verified");
    } catch (err) {
      toast(`Engine install failed: ${err}`, true);
    } finally {
      store.setEngineInstallState(null);
    }
  },
  async saveEngineOverrides(overrides) {
    store.engineOverrides = overrides;
    try {
      const st = await invoke("save_engine_overrides", { overrides });
      store.setEngineStatus(st);
      toast("Saved binary directory");
      return st;
    } catch (err) {
      toast(String(err), true);
      throw err;
    }
  },
  async readClipboard() {
    try {
      return await invoke("read_clipboard_text");
    } catch {
      try {
        return await navigator.clipboard.readText();
      } catch {
        return "";
      }
    }
  },
  async pasteAndQuickDownload(opts) {
    return invoke("paste_and_quick_download", { options: opts });
  },
  async enqueueUrls(urls, opts) {
    const items = urls.map((url) => ({
      url,
      title: null,
      uploader: null,
      thumbnail: null,
      duration: null,
      options: opts,
    }));
    const snap = await invoke("enqueue_downloads", { items });
    store.setQueue(snap);
  },
  async enqueueRawItems(items) {
    const snap = await invoke("enqueue_downloads", { items });
    store.setQueue(snap);
  },
  async pauseJob(id) {
    store.setQueue(await invoke("pause_job", { id }));
  },
  async pauseAll() {
    store.setQueue(await invoke("pause_all_jobs"));
  },
  async resumeJob(id) {
    store.setQueue(await invoke("resume_job", { id }));
  },
  async resumeAll() {
    store.setQueue(await invoke("resume_all_jobs"));
  },
  async retryAllFailed() {
    store.setQueue(await invoke("retry_all_failed_jobs"));
    toast("Re-queued failed downloads");
  },
  async removeJob(id) {
    store.setQueue(await invoke("remove_job", { id }));
  },
  async clearFinished() {
    store.setQueue(await invoke("clear_finished_jobs"));
  },
  async setMaxConcurrent(n) {
    store.setQueue(await invoke("set_max_concurrent", { maxConcurrent: n }));
  },
  async clearHistory() {
    await invoke("clear_history");
    store.setHistory([]);
    toast("History cleared");
  },
  async removeHistoryItem(id) {
    const next = await invoke("remove_history_item", { id });
    store.setHistory(next);
  },
  async copyText(text) {
    try {
      await navigator.clipboard.writeText(String(text || ""));
      toast("Copied URL to clipboard");
    } catch {
      toast("Could not copy to clipboard", true);
    }
  },
  async pickOutputFolder(initialDir) {
    return invoke("pick_output_folder", { initialDir: initialDir || null }).catch(() => null);
  },
  async pickCookiesFile() {
    return invoke("pick_cookies_file").catch(() => null);
  },
  openFile(path) {
    invoke("open_file", { path }).catch((e) => toast(String(e), true));
  },
  revealInFolder(path) {
    invoke("reveal_in_folder", { path }).catch((e) => toast(String(e), true));
  },
  openOutputFolder(path) {
    invoke("open_output_folder", { path: path || null }).catch((e) => toast(String(e), true));
  },
  resizeCompact(width) {
    invoke("resize_compact_window", { width }).catch(() => {});
  },
  async checkForUpdates(silent = false) {
    const ver = store.appVersion || (await invoke("get_app_version").catch(() => "0.1.11"));
    store.appVersion = ver;
    const res = await checkForGithubUpdate(ver, { isMac: isMacOS });
    store.updateInfo = res;
    store.emit("update", res);
    if (res.status === "available") {
      updatePill.hidden = false;
      updatePill.textContent = `UPDATE v${res.latestVersion}`;
      updatePill.title = `Click to install YT Studio v${res.latestVersion}`;
      if (!silent) toast(res.message);
    } else {
      updatePill.hidden = true;
      if (!silent) toast(res.message, res.status === "error");
    }
    return res;
  },
  async installAppUpdate() {
    if (!store.updateInfo || store.updateInfo.status !== "available") return "error";
    const targetVer = store.updateInfo.latestVersion;
    toast(`Downloading YT Studio v${targetVer}...`);
    updatePill.disabled = true;
    updatePill.textContent = "UPDATING…";
    const restorePill = () => {
      updatePill.disabled = false;
      updatePill.textContent = `UPDATE v${targetVer}`;
    };
    const outcome = await triggerAppUpdate(store.updateInfo, invoke);
    if (outcome === "restarting") {
      updatePill.textContent = "RESTARTING…";
      toast(`Installing v${targetVer} — restarting...`);
      // Safety fallback so topbar updatePill never gets stuck disabled
      setTimeout(restorePill, 3500);
    } else {
      restorePill();
      toast(
        outcome === "browser" ? "Opened GitHub release in browser" : "Update failed",
        outcome !== "browser"
      );
    }
    return outcome;
  },
};

// Mount views
const captureView = createCaptureView(document.getElementById("paneCapture"), store, actions);
const outputDock = createOutputDock(document.getElementById("outputDock"), store, actions);
createQueueView(document.getElementById("paneQueue"), store, actions);
createHistoryView(document.getElementById("paneHistory"), store, actions);
createSettingsView(document.getElementById("paneSettings"), store, actions);
const compactWidget = createCompactWidget(document.getElementById("compactView"), store, actions);
const btnPinCompact = document.getElementById("btnPinCompact");

// --- Navigation Tabs ---
let currentVisibleTab = store.activeTab;
function switchTab(tab) {
  if (!tab || tab === currentVisibleTab) return;
  currentVisibleTab = tab;
  document.querySelectorAll(".top-nav-tabs .nav-item").forEach((b) => {
    b.classList.toggle("active", b.dataset.tab === tab);
  });
  let revealedPane = null;
  document.querySelectorAll(".workspace .view-pane").forEach((p) => {
    const active = p.dataset.pane === tab;
    p.classList.toggle("active", active);
    if (active) revealedPane = p;
  });
  // Snap sliding pills ONLY inside the newly revealed pane (never on document, which would cancel top-nav glide)
  if (revealedPane) {
    requestAnimationFrame(() => syncAllSlidingPills(true, revealedPane));
  }
}

document.querySelectorAll(".top-nav-tabs .nav-item").forEach((btn) => {
  btn.addEventListener("click", () => store.setActiveTab(btn.dataset.tab));
});

store.on("tab", switchTab);

engPill.addEventListener("click", () => store.setActiveTab("settings"));
ffPill.addEventListener("click", () => store.setActiveTab("settings"));
updatePill?.addEventListener("click", () => actions.installAppUpdate());

// --- Topbar Telemetry Sync ---
function syncTopbarEngine(eng) {
  if (!eng) return;
  if (eng.ytDlp?.available) {
    engDot.className = "pill-dot ok";
    engLabel.textContent = `YT-DLP ${eng.ytDlp.version || "OK"}`;
    engPill.classList.add("is-ok");
    engPill.classList.remove("is-warn");
  } else {
    engDot.className = "pill-dot warn";
    engLabel.textContent = "SETUP ENGINE";
    engPill.classList.add("is-warn");
    engPill.classList.remove("is-ok");
  }
  if (eng.ffmpeg?.available) {
    ffPill.textContent = "FFMPEG OK";
    ffPill.classList.add("is-ok");
    ffPill.classList.remove("is-warn");
  } else {
    ffPill.textContent = "FFMPEG MISSING";
    ffPill.classList.add("is-warn");
    ffPill.classList.remove("is-ok");
  }
}

function syncTopbarQueue(q) {
  const pending = (q.activeCount || 0) + (q.queuedCount || 0);
  navQueueBadge.hidden = pending === 0;
  navQueueBadge.textContent = String(pending);
  if (q.activeCount > 0) {
    speedPill.textContent =
      q.aggregateSpeedBps > 0
        ? `${q.activeCount} ACTIVE · ${formatSpeed(q.aggregateSpeedBps)}`
        : `${q.activeCount} ACTIVE`;
    engDot.className = "pill-dot busy";
  } else {
    speedPill.textContent = q.queuedCount > 0 ? `${q.queuedCount} QUEUED` : "IDLE";
    if (store.engineStatus?.ytDlp?.available) engDot.className = "pill-dot ok";
  }
}

store.on("engine", syncTopbarEngine);
store.on("queue", syncTopbarQueue);

// --- Compact <-> Full Mode Switching ---
const nextFrame = () => new Promise((r) => requestAnimationFrame(() => r()));
const waitMs = (ms) => new Promise((r) => setTimeout(r, ms));

async function setWindowMode(full) {
  if (isModeSwitching || isFullMode === full) return;
  isModeSwitching = true;
  try {
    shell.classList.add("mode-fading");
    await waitMs(110);

    isFullMode = full;
    document.documentElement.classList.toggle("is-compact-mode", !full);
    if (!full) applyWindowFrameState({ maximized: false, fullscreen: false, snapped: false });
    shell.classList.toggle("mode-full", full);

    const compactW = compactWidget.getPreferredWidth ? compactWidget.getPreferredWidth() : DEFAULT_COMPACT_W;
    const compactH = Math.round(compactW / COMPACT_RATIO);
    const spec = full
      ? FULL_SIZE
      : { width: compactW, height: compactH, minWidth: 460, minHeight: Math.round(460 / COMPACT_RATIO) };

    await invoke("set_window_size", {
      width: spec.width,
      height: spec.height,
      minWidth: spec.minWidth,
      minHeight: spec.minHeight,
      anchorRight: true,
      resizable: full,
      isFull: full,
    }).catch(() => {});
    await invoke("set_always_on_top", { onTop: full ? isPinnedFull : isPinnedCompact }).catch(() => {});

    await nextFrame();
    if (!full) compactWidget.syncScale();
    else await syncMaximizeBtn();
    await nextFrame();
    shell.classList.remove("mode-fading");
    await waitMs(150);
  } finally {
    shell.classList.remove("mode-fading");
    isModeSwitching = false;
  }
}

document.getElementById("btnExpand").addEventListener("click", (e) => {
  e.stopPropagation();
  setWindowMode(true);
});
document.getElementById("btnCollapse").addEventListener("click", (e) => {
  e.stopPropagation();
  setWindowMode(false);
});

btnPin.addEventListener("click", async () => {
  isPinnedFull = !isPinnedFull;
  btnPin.classList.toggle("active", isPinnedFull);
  store.saveUiPref("pinned", isPinnedFull);
  await invoke("set_always_on_top", { onTop: isPinnedFull }).catch(() => {});
});

btnPinCompact.addEventListener("click", async (e) => {
  e.stopPropagation();
  isPinnedCompact = !isPinnedCompact;
  btnPinCompact.classList.toggle("active", isPinnedCompact);
  store.saveUiPref("pinnedCompact", isPinnedCompact);
  if (!isFullMode) {
    await invoke("set_always_on_top", { onTop: isPinnedCompact }).catch(() => {});
  }
});

function applyWindowFrameState(state) {
  if (state && (state.mode === "compact" || state.mode === "full") && !isModeSwitching) {
    const nextFull = state.mode === "full";
    if (nextFull !== isFullMode) {
      isFullMode = nextFull;
      document.documentElement.classList.toggle("is-compact-mode", !isFullMode);
      shell.classList.toggle("mode-full", isFullMode);
      if (!isFullMode) requestAnimationFrame(() => compactWidget.syncScale());
    }
  }
  const maximized = Boolean(isFullMode && state?.maximized);
  const fullscreen = Boolean(isFullMode && state?.fullscreen);
  const snapped = Boolean(isFullMode && state?.snapped);
  const edge = maximized || fullscreen || snapped;

  document.documentElement.classList.toggle("is-maximized", maximized);
  document.documentElement.classList.toggle("is-fullscreen", fullscreen);
  document.documentElement.classList.toggle("is-snapped", snapped);
  shell.classList.toggle("is-edge-to-edge", edge);
  btnMax.classList.toggle("is-maximized", maximized || fullscreen);
}

async function syncMaximizeBtn() {
  try {
    applyWindowFrameState(await invoke("get_window_state"));
  } catch {}
}

document.getElementById("btnMin").addEventListener("click", () => {
  invoke("minimize_window").catch(() => getCurrentWindow().minimize());
});

btnMax.addEventListener("click", async () => {
  try {
    applyWindowFrameState(await invoke("toggle_maximize_window"));
  } catch {}
});

function getClosePrefKey() {
  return isMacOS ? "closeActionMac" : "closeActionWin";
}

function showCloseModal() {
  if (closeModalEl) return;
  const targetSurface = isMacOS ? "top menu bar" : "system tray";
  const hideBtnLabel = isMacOS ? "HIDE TO MENU BAR" : "HIDE TO TRAY";
  const backdrop = document.createElement("div");
  backdrop.className = "close-modal-backdrop";
  backdrop.innerHTML = `
    <div class="close-modal-card" role="dialog" aria-modal="true">
      <div class="close-modal-title">Close YT Studio?</div>
      <div class="close-modal-desc">Keep active downloads running quietly in the ${targetSurface}, or quit the application completely.</div>
      <label class="close-modal-remember">
        <input type="checkbox" id="chkRememberClose" checked />
        <span>Remember my choice (changeable in Settings)</span>
      </label>
      <div class="close-modal-actions">
        <button type="button" class="action-btn primary" id="btnModalTray">${hideBtnLabel}</button>
        <button type="button" class="action-btn danger" id="btnModalQuit">QUIT APP</button>
      </div>
    </div>
  `;
  const onKeyDown = (e) => {
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      cleanup();
    }
  };
  const cleanup = () => {
    window.removeEventListener("keydown", onKeyDown, true);
    backdrop.remove();
    closeModalEl = null;
  };
  window.addEventListener("keydown", onKeyDown, true);
  backdrop.addEventListener("click", (e) => {
    if (e.target === backdrop) cleanup();
  });
  backdrop.querySelector("#btnModalTray").addEventListener("click", () => {
    if (backdrop.querySelector("#chkRememberClose").checked) {
      store.saveUiPref(getClosePrefKey(), "tray");
    }
    cleanup();
    invoke("hide_to_tray").catch(() => {});
  });
  backdrop.querySelector("#btnModalQuit").addEventListener("click", () => {
    if (backdrop.querySelector("#chkRememberClose").checked) {
      store.saveUiPref(getClosePrefKey(), "quit");
    }
    cleanup();
    invoke("quit_app").catch(() => {});
  });
  document.body.appendChild(backdrop);
  closeModalEl = backdrop;
}

function handleCloseRequest() {
  const saved = store.getUiPref(getClosePrefKey(), null);
  if (saved === "tray") {
    invoke("hide_to_tray").catch(() => {});
  } else if (saved === "quit") {
    invoke("quit_app").catch(() => {});
  } else {
    showCloseModal();
  }
}

document.getElementById("btnCloseFull").addEventListener("click", handleCloseRequest);
document.getElementById("btnCloseCompact").addEventListener("click", (e) => {
  e.stopPropagation();
  invoke("hide_to_tray").catch(() => {});
});

// --- Global Drag-and-Drop URL Handling in Full Mode ---
let dragDepth = 0;
window.addEventListener("dragenter", (e) => {
  if (!isFullMode) return;
  dragDepth++;
  dropOverlay.hidden = false;
  e.preventDefault();
});
window.addEventListener("dragover", (e) => {
  if (!isFullMode) return;
  e.preventDefault();
});
window.addEventListener("dragleave", () => {
  if (!isFullMode) return;
  dragDepth = Math.max(0, dragDepth - 1);
  if (dragDepth === 0) dropOverlay.hidden = true;
});
window.addEventListener("drop", (e) => {
  if (!isFullMode) return;
  e.preventDefault();
  dragDepth = 0;
  dropOverlay.hidden = true;
  const raw = e.dataTransfer?.getData("text/uri-list") || e.dataTransfer?.getData("text/plain") || "";
  const urls = extractUrls(raw);
  if (!urls.length) return;
  store.setActiveTab("capture");
  if (urls.length === 1) {
    captureView.setUrlAndInspect(urls[0]);
  } else {
    captureView.setUrlAndInspect(urls.join("\n"));
  }
});

// --- Keyboard Shortcuts ---
window.addEventListener("keydown", (e) => {
  if (e.key === "F11") {
    e.preventDefault();
    invoke("toggle_fullscreen_window").then(applyWindowFrameState).catch(() => {});
    return;
  }
  const hotkeysOn = store.getUiPref("hotkeysEnabled", true) !== false;
  if (!hotkeysOn) return;

  const inInput = ["INPUT", "TEXTAREA", "SELECT"].includes(document.activeElement?.tagName);
  if (!inInput && !e.ctrlKey && !e.metaKey && !e.altKey && (e.key === "c" || e.key === "C")) {
    e.preventDefault();
    setWindowMode(!isFullMode);
    return;
  }
  if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
    e.preventDefault();
    store
      .enqueueCurrentSelection()
      .then((n) => {
        toast(`Queued ${n} download${n === 1 ? "" : "s"}`);
        store.setActiveTab("queue");
      })
      .catch((err) => toast(err.message || String(err), true));
    return;
  }
  if (!inInput && (e.ctrlKey || e.metaKey) && (e.key === "v" || e.key === "V")) {
    e.preventDefault();
    actions.readClipboard().then((txt) => {
      const urls = extractUrls(txt);
      if (!urls.length) return;
      if (isFullMode) {
        store.setActiveTab("capture");
        captureView.setUrlAndInspect(urls.join("\n"));
      } else if (compactWidget.loadUrls) {
        compactWidget.loadUrls(urls);
      }
    });
  }
});

window.addEventListener("resize", () => {
  if (isFullMode) syncMaximizeBtn();
  else compactWidget.syncScale();
});

// --- Visibility & Backend Throttling Sync (Bug #10) ---
document.addEventListener("visibilitychange", () => {
  invoke("set_ui_surface_active", { active: !document.hidden }).catch(() => {});
});
invoke("set_ui_surface_active", { active: !document.hidden }).catch(() => {});

// --- Backend Event Subscriptions ---
listen("window-state-changed", (e) => {
  if (e?.payload) applyWindowFrameState(e.payload);
});
listen("queue-updated", (e) => {
  if (e?.payload) store.setQueue(e.payload, true);
});
listen("history-updated", (e) => {
  if (e?.payload) store.setHistory(e.payload, true);
});
listen("throughput-tick", (e) => {
  if (!e?.payload) return;
  outputDock.pushThroughput(e.payload);
  compactWidget.updateThroughput(e.payload);
});
listen("engine-status-changed", (e) => {
  if (e?.payload) store.setEngineStatus(e.payload, true);
});
listen("engine-install-progress", (e) => {
  if (!e?.payload) return;
  const p = e.payload;
  store.setEngineInstallState({
    running: p.stage !== "error",
    component: p.component,
    stage: p.stage,
    percent: p.percent,
    message: p.message,
  });
});
listen("tray-toggle-mode", () => setWindowMode(!isFullMode));
listen("toast-message", (e) => {
  if (typeof e?.payload === "string") toast(e.payload);
});
listen("request-close-prompt", () => showCloseModal());

// --- Boot Hydration ---
store.hydrate().then(async () => {
  const theme = store.getUiPref("theme", isMacOS ? "liquidglass" : "obsidian");
  applyThemeToDocument(theme);
  isPinnedFull = Boolean(store.getUiPref("pinned", false));
  isPinnedCompact = Boolean(store.getUiPref("pinnedCompact", false));
  btnPin.classList.toggle("active", isPinnedFull);
  btnPinCompact.classList.toggle("active", isPinnedCompact);
  store.appVersion = await invoke("get_app_version").catch(() => "0.1.11");
  store.emit("update", store.updateInfo);
  syncMaximizeBtn();
  setTimeout(() => actions.checkForUpdates(true), 4000);
});
