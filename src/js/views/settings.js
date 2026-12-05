// Settings View: Auto-Managed Engine, Studio Themes, Output & Network Defaults
// Mounted once and updated in place so switches glide, pills slide, hover spotlights stay alive,
// and runButtonAction() / wireUpdateCheckButton() emerald confirmation flashes complete uninterrupted.

import { getVisibleThemes, applyThemeToDocument, detectPlatform } from "../themes.js";
import { FILENAME_TEMPLATES } from "../store.js";
import { runButtonAction, wireUpdateCheckButton } from "../components/micro-interactions.js";

function esc(s) {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

const RATE_OPTS = [
  { id: "", label: "Unlimited" },
  { id: "5M", label: "5 MB/s" },
  { id: "10M", label: "10 MB/s" },
  { id: "25M", label: "25 MB/s" },
  { id: "50M", label: "50 MB/s" },
];

export function createSettingsView(container, store, actions) {
  const isMacOS = detectPlatform() === "macos";
  const closePrefKey = isMacOS ? "closeActionMac" : "closeActionWin";
  const visibleThemes = getVisibleThemes(isMacOS);

  container.innerHTML = `
    <div class="view-header">
      <div>
        <h2 class="view-title">Settings</h2>
        <p class="view-subtitle">Managed Media Engine, Studio Themes, Output Templates &amp; Workflow Preferences</p>
      </div>
    </div>

    <!-- AUTO-MANAGED ENGINE CARD -->
    <div class="studio-card">
      <div class="card-head" style="flex-wrap:wrap">
        <div style="min-width:0;flex:1 1 260px">
          <div class="card-title">MEDIA ENGINE (AUTO-MANAGED)</div>
          <div class="set-row-desc" id="setManagedDirDesc" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">
            Managed folder: <span class="stream-mono" id="setManagedDirVal">—</span>
          </div>
        </div>
        <div style="display:flex;gap:6px;flex-shrink:0">
          <button type="button" class="action-btn row-btn" id="btnEngRefresh">RE-CHECK</button>
          <button type="button" class="action-btn primary" id="btnEngInstallAll">INSTALL / UPDATE ALL</button>
        </div>
      </div>

      <div class="engine-bin-grid" id="engBinsSlot"></div>
      <div id="engInstallSlot"></div>

      <div class="set-row">
        <div class="set-row-copy">
          <div class="set-row-title">Custom Binaries Directory (Optional)</div>
          <div class="set-row-desc">Override managed &amp; PATH lookup with a custom folder containing yt-dlp / ffmpeg</div>
        </div>
        <div class="set-row-ctrl">
          <input type="text" id="setCustomBinDir" class="studio-input set-input-sm" placeholder="Leave blank for auto-managed" />
          <button type="button" class="action-btn row-btn" id="btnSaveBinDir">SAVE</button>
        </div>
      </div>
    </div>

    <div class="settings-grid">
      <!-- APPEARANCE & WORKFLOW -->
      <div class="studio-card settings-group">
        <div class="card-title">Appearance &amp; Studio Workflow</div>

        <div class="set-row">
          <div class="set-row-copy">
            <div class="set-row-title">Studio Theme</div>
            <div class="set-row-desc">Matches iD Interface surface &amp; texture suite</div>
          </div>
          <select class="dock-select set-select-fixed" id="setThemeSelect">
            ${visibleThemes.map((t) => `<option value="${t.id}">${t.name}</option>`).join("")}
          </select>
        </div>

        <div class="set-row">
          <div class="set-row-copy">
            <div class="set-row-title">Window Close Action</div>
            <div class="set-row-desc">Behavior when clicking the top-right close button</div>
          </div>
          <div class="seg-group" id="setCloseActSeg">
            <button type="button" class="seg-btn" data-closeact="ask">ASK</button>
            <button type="button" class="seg-btn" data-closeact="tray">TRAY</button>
            <button type="button" class="seg-btn" data-closeact="quit">QUIT</button>
          </div>
        </div>

        <div class="set-row">
          <div class="set-row-copy">
            <div class="set-row-title">Studio Hotkeys</div>
            <div class="set-row-desc">C Compact · Ctrl+V Smart Paste · Ctrl+Enter Queue · F11 Fullscreen</div>
          </div>
          <button type="button" class="switch-toggle" id="togHotkeys" aria-label="Toggle Studio Hotkeys"></button>
        </div>

        <div class="set-row">
          <div class="set-row-copy">
            <div class="set-row-title" id="setUpdateTitle">YT Studio Updates · v0.1.11</div>
            <div class="set-row-desc" id="setUpdateDesc">Checks GitHub Releases (1ps3/YT-Studio)</div>
          </div>
          <div class="set-row-ctrl">
            <button type="button" class="action-btn row-btn" id="btnCheckAppUpd">CHECK</button>
          </div>
        </div>
      </div>

      <!-- OUTPUT & NETWORK DEFAULTS -->
      <div class="studio-card settings-group">
        <div class="card-title">Output &amp; Network Defaults</div>

        <div class="set-row">
          <div class="set-row-copy">
            <div class="set-row-title">Download Folder</div>
            <div class="set-row-desc set-ellipsis" id="setOutputDirDesc">Not set</div>
          </div>
          <div class="set-row-ctrl">
            <button type="button" class="action-btn row-btn" id="btnSetPickDir">BROWSE</button>
            <button type="button" class="action-btn row-btn" id="btnSetOpenDir">OPEN</button>
          </div>
        </div>

        <div class="set-row">
          <div class="set-row-copy">
            <div class="set-row-title">Filename Template</div>
            <div class="set-row-desc">Audio-only auto-strips height tags cleanly</div>
          </div>
          <select class="dock-select set-select-fixed" id="setTplPreset">
            ${FILENAME_TEMPLATES.map((t) => `<option value="${esc(t.id)}">${t.label}</option>`).join("")}
          </select>
        </div>

        <div class="set-row">
          <div class="set-row-copy">
            <div class="set-row-title">Custom Output Pattern</div>
            <div class="set-row-desc">yt-dlp filename template tokens</div>
          </div>
          <input type="text" id="setTplCustom" class="studio-input set-input-sm" />
        </div>

        <div class="set-row">
          <div class="set-row-copy">
            <div class="set-row-title">Bandwidth Rate Limit</div>
            <div class="set-row-desc">Cap per-worker download throughput</div>
          </div>
          <select class="dock-select" id="setRateLimit" style="width:130px;flex-shrink:0">
            ${RATE_OPTS.map((r) => `<option value="${r.id}">${r.label}</option>`).join("")}
          </select>
        </div>
      </div>
    </div>
  `;

  const managedDirDesc = container.querySelector("#setManagedDirDesc");
  const managedDirVal = container.querySelector("#setManagedDirVal");
  const btnEngRefresh = container.querySelector("#btnEngRefresh");
  const btnEngInstallAll = container.querySelector("#btnEngInstallAll");
  const engBinsSlot = container.querySelector("#engBinsSlot");
  const engInstallSlot = container.querySelector("#engInstallSlot");
  const customBinInput = container.querySelector("#setCustomBinDir");
  const btnSaveBinDir = container.querySelector("#btnSaveBinDir");
  const themeSelect = container.querySelector("#setThemeSelect");
  const closeActBtns = Array.from(container.querySelectorAll("[data-closeact]"));
  const togHotkeys = container.querySelector("#togHotkeys");
  const updateTitle = container.querySelector("#setUpdateTitle");
  const updateDesc = container.querySelector("#setUpdateDesc");
  const btnCheckAppUpd = container.querySelector("#btnCheckAppUpd");
  const outputDirDesc = container.querySelector("#setOutputDirDesc");
  const btnSetPickDir = container.querySelector("#btnSetPickDir");
  const btnSetOpenDir = container.querySelector("#btnSetOpenDir");
  const tplPreset = container.querySelector("#setTplPreset");
  const tplCustom = container.querySelector("#setTplCustom");
  const rateLimit = container.querySelector("#setRateLimit");

  function syncEngineSection() {
    const eng = store.engineStatus;
    const inst = store.engineInstallState;
    const running = Boolean(inst?.running);

    if (managedDirDesc) managedDirDesc.title = eng?.managedDir || "";
    if (managedDirVal) managedDirVal.textContent = eng?.managedDir || "—";

    btnEngInstallAll.disabled = running;
    btnEngInstallAll.textContent = running ? "INSTALLING…" : "INSTALL / UPDATE ALL";
    if (running) {
      btnEngRefresh.disabled = true;
    } else if (!btnEngRefresh._uiFlashOrig) {
      btnEngRefresh.disabled = false;
    }

    const binCard = (label, info, key) => {
      const ok = Boolean(info?.available);
      return `
        <div class="engine-bin-tile">
          <div class="engine-bin-head">
            <span class="engine-bin-name">${label}</span>
            <span class="pill-dot ${ok ? "ok" : "warn"}"></span>
          </div>
          <div class="engine-bin-ver" title="${esc(info?.version || info?.path || "Not installed")}">
            ${ok ? esc(info.version || "Available") : "Not installed"}
          </div>
          <div class="engine-bin-foot">
            <span class="micro-label">${esc((info?.source || "missing").toUpperCase())}</span>
            <button type="button" class="action-btn sm" data-instbin="${key}" ${running ? "disabled" : ""}>${ok ? "UPDATE" : "INSTALL"}</button>
          </div>
        </div>
      `;
    };

    engBinsSlot.innerHTML = [
      binCard("yt-dlp", eng?.ytDlp, "yt-dlp"),
      binCard("ffmpeg", eng?.ffmpeg, "ffmpeg"),
      binCard("ffprobe", eng?.ffprobe, "ffmpeg"),
      binCard("deno", eng?.deno, "deno"),
    ].join("");

    engBinsSlot.querySelectorAll("[data-instbin]").forEach((btn) => {
      btn.addEventListener("click", () => actions.installEngine([btn.dataset.instbin]));
    });

    if (running) {
      const pct = Math.round(inst.percent || 0);
      engInstallSlot.innerHTML = `
        <div style="display:flex;flex-direction:column;gap:5px">
          <div style="display:flex;justify-content:space-between;font-size:10.5px;color:var(--text-secondary)">
            <span>${esc(inst.message || "Installing...")}</span>
            <span class="stream-mono">${pct}%</span>
          </div>
          <div class="job-progress-track">
            <div class="job-progress-fill is-active" style="width:${pct}%"></div>
          </div>
        </div>
      `;
    } else if (engInstallSlot.innerHTML) {
      engInstallSlot.innerHTML = "";
    }

    if (document.activeElement !== customBinInput) {
      customBinInput.value = store.engineOverrides?.customBinDir || "";
    }
  }

  function syncPrefsSection() {
    const curTheme = store.getUiPref("theme", isMacOS ? "liquidglass" : "obsidian");
    if (themeSelect.value !== curTheme) themeSelect.value = curTheme;

    const closeAction = store.getUiPref(closePrefKey, "ask") || "ask";
    closeActBtns.forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.closeact === closeAction);
    });

    const hotkeysOn = store.getUiPref("hotkeysEnabled", true) !== false;
    togHotkeys.classList.toggle("on", hotkeysOn);
  }

  function syncOptionsSection() {
    const o = store.options;
    outputDirDesc.textContent = o.outputDir || "Not set";
    outputDirDesc.title = o.outputDir || "";

    if (FILENAME_TEMPLATES.some((t) => t.id === o.filenameTemplate)) {
      tplPreset.value = o.filenameTemplate;
    }
    if (document.activeElement !== tplCustom) {
      tplCustom.value = o.filenameTemplate || "";
    }
    const nextRate = o.rateLimit || "";
    if (rateLimit.value !== nextRate) rateLimit.value = nextRate;
  }

  const updateCtrl = wireUpdateCheckButton(btnCheckAppUpd, {
    checkFn: () => actions.checkForUpdates(false),
    onUpdateFn: () => actions.installAppUpdate(),
    statusEl: updateDesc,
    currentVersion: store.appVersion || "0.1.11",
  });

  function syncUpdateSection() {
    const ver = store.appVersion || "0.1.11";
    updateTitle.textContent = `YT Studio Updates · v${ver}`;
    if (store.updateInfo) {
      updateCtrl.syncExternalResult(store.updateInfo);
    }
  }

  // Event listeners wired once (never torn down)
  btnEngRefresh.addEventListener("click", () => {
    runButtonAction(btnEngRefresh, () => actions.refreshEngineStatus(), {
      pendingLabel: "CHECKING…",
      okLabel: "OK ✓",
      duration: 1200,
    });
  });

  btnEngInstallAll.addEventListener("click", () => actions.installEngine([]));

  btnSaveBinDir.addEventListener("click", () => {
    const val = customBinInput.value.trim() || null;
    runButtonAction(btnSaveBinDir, () => actions.saveEngineOverrides({ customBinDir: val }), {
      pendingLabel: "SAVING…",
      okLabel: "SAVED ✓",
      duration: 1300,
    });
  });

  themeSelect.addEventListener("change", (ev) => {
    const id = ev.target.value;
    applyThemeToDocument(id);
    store.saveUiPref("theme", id);
  });

  closeActBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      const val = btn.dataset.closeact;
      closeActBtns.forEach((b) => b.classList.toggle("active", b === btn));
      store.saveUiPref(closePrefKey, val === "ask" ? null : val);
    });
  });

  togHotkeys.addEventListener("click", () => {
    const next = !(store.getUiPref("hotkeysEnabled", true) !== false);
    togHotkeys.classList.toggle("on", next);
    store.saveUiPref("hotkeysEnabled", next);
  });

  btnSetPickDir.addEventListener("click", async () => {
    const picked = await actions.pickOutputFolder(store.options.outputDir);
    if (picked) store.updateOptions({ outputDir: picked });
  });

  btnSetOpenDir.addEventListener("click", () => {
    actions.openOutputFolder(store.options.outputDir);
  });

  tplPreset.addEventListener("change", (ev) => {
    store.updateOptions({ filenameTemplate: ev.target.value });
  });

  tplCustom.addEventListener("change", (ev) => {
    const v = ev.target.value.trim();
    if (v) store.updateOptions({ filenameTemplate: v });
  });

  rateLimit.addEventListener("change", (ev) => {
    store.updateOptions({ rateLimit: ev.target.value || null });
  });

  function syncAll() {
    syncEngineSection();
    syncPrefsSection();
    syncOptionsSection();
    syncUpdateSection();
  }

  store.on("engine", syncEngineSection);
  store.on("engine-install", syncEngineSection);
  store.on("options", syncOptionsSection);
  store.on("prefs", syncPrefsSection);
  store.on("update", syncUpdateSection);
  store.on("hydrated", syncAll);
  syncAll();
}
