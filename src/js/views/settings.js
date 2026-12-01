// Settings View: Auto-Managed Engine, Studio Themes, Output & Network Defaults

import { getVisibleThemes, applyThemeToDocument } from "../themes.js";
import { FILENAME_TEMPLATES } from "../store.js";

function esc(s) {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function createSettingsView(container, store, actions) {
  const isMacOS = /Mac|Macintosh|MacIntel/i.test(navigator.platform || navigator.userAgent || "");
  const closePrefKey = isMacOS ? "closeActionMac" : "closeActionWin";

  function render() {
    const eng = store.engineStatus;
    const inst = store.engineInstallState;
    const o = store.options;
    const curTheme = store.getUiPref("theme", isMacOS ? "liquidglass" : "obsidian");
    const closeAction = store.getUiPref(closePrefKey, "ask") || "ask";
    const hotkeysOn = store.getUiPref("hotkeysEnabled", true) !== false;
    const visibleThemes = getVisibleThemes(isMacOS);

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
            <button type="button" class="action-btn sm" style="padding:2px 7px;font-size:8.5px" data-instbin="${key}" ${inst?.running ? "disabled" : ""}>${ok ? "UPDATE" : "INSTALL"}</button>
          </div>
        </div>
      `;
    };

    const rateOpts = [
      { id: "", label: "Unlimited" },
      { id: "5M", label: "5 MB/s" },
      { id: "10M", label: "10 MB/s" },
      { id: "25M", label: "25 MB/s" },
      { id: "50M", label: "50 MB/s" },
    ];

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
            <div class="set-row-desc" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title="${esc(eng?.managedDir || "")}">Managed folder: <span class="stream-mono">${esc(eng?.managedDir || "—")}</span></div>
          </div>
          <div style="display:flex;gap:6px;flex-shrink:0">
            <button type="button" class="action-btn sm" id="btnEngRefresh" ${inst?.running ? "disabled" : ""}>RE-CHECK</button>
            <button type="button" class="action-btn sm primary" id="btnEngInstallAll" ${inst?.running ? "disabled" : ""}>${inst?.running ? "INSTALLING..." : "INSTALL / UPDATE ALL"}</button>
          </div>
        </div>

        <div class="engine-bin-grid">
          ${binCard("yt-dlp", eng?.ytDlp, "yt-dlp")}
          ${binCard("ffmpeg", eng?.ffmpeg, "ffmpeg")}
          ${binCard("ffprobe", eng?.ffprobe, "ffmpeg")}
          ${binCard("deno", eng?.deno, "deno")}
        </div>

        ${
          inst?.running
            ? `
          <div style="display:flex;flex-direction:column;gap:5px">
            <div style="display:flex;justify-content:space-between;font-size:10.5px;color:var(--text-secondary)">
              <span>${esc(inst.message || "Installing...")}</span>
              <span class="stream-mono">${Math.round(inst.percent || 0)}%</span>
            </div>
            <div class="job-progress-track">
              <div class="job-progress-fill is-active" style="width:${Math.round(inst.percent || 0)}%"></div>
            </div>
          </div>
        `
            : ""
        }

        <div class="set-row">
          <div class="set-row-copy">
            <div class="set-row-title">Custom Binaries Directory (Optional)</div>
            <div class="set-row-desc">Override managed &amp; PATH lookup with a custom folder containing yt-dlp / ffmpeg</div>
          </div>
          <div class="set-row-ctrl">
            <input type="text" id="setCustomBinDir" class="studio-input set-input-sm" placeholder="Leave blank for auto-managed" value="${esc(store.engineOverrides?.customBinDir || "")}" />
            <button type="button" class="action-btn sm" id="btnSaveBinDir">SAVE</button>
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
              ${visibleThemes
                .map((t) => `<option value="${t.id}" ${t.id === curTheme ? "selected" : ""}>${t.name}</option>`)
                .join("")}
            </select>
          </div>

          <div class="set-row">
            <div class="set-row-copy">
              <div class="set-row-title">Window Close Action</div>
              <div class="set-row-desc">Behavior when clicking the top-right close button</div>
            </div>
            <div class="seg-group">
              <button type="button" class="seg-btn ${closeAction === "ask" ? "active" : ""}" data-closeact="ask">ASK</button>
              <button type="button" class="seg-btn ${closeAction === "tray" ? "active" : ""}" data-closeact="tray">TRAY</button>
              <button type="button" class="seg-btn ${closeAction === "quit" ? "active" : ""}" data-closeact="quit">QUIT</button>
            </div>
          </div>

          <div class="set-row">
            <div class="set-row-copy">
              <div class="set-row-title">Studio Hotkeys</div>
              <div class="set-row-desc">C Compact · Ctrl+V Smart Paste · Ctrl+Enter Queue · F11 Fullscreen</div>
            </div>
            <button type="button" class="switch-toggle ${hotkeysOn ? "on" : ""}" id="togHotkeys"></button>
          </div>

          <div class="set-row">
            <div class="set-row-copy">
              <div class="set-row-title">YT Studio Updates · v${esc(store.appVersion || "0.1.9")}</div>
              <div class="set-row-desc">${esc(store.updateInfo?.message || "Checks GitHub Releases (1ps3/YT-Studio)")}</div>
            </div>
            <div class="set-row-ctrl">
              ${
                store.updateInfo?.status === "available"
                  ? `<button type="button" class="action-btn sm primary" id="btnInstallAppUpd">INSTALL v${esc(store.updateInfo.latestVersion)}</button>`
                  : ""
              }
              <button type="button" class="action-btn sm" id="btnCheckAppUpd">CHECK</button>
            </div>
          </div>
        </div>

        <!-- OUTPUT & NETWORK DEFAULTS -->
        <div class="studio-card settings-group">
          <div class="card-title">Output &amp; Network Defaults</div>

          <div class="set-row">
            <div class="set-row-copy">
              <div class="set-row-title">Download Folder</div>
              <div class="set-row-desc set-ellipsis" title="${esc(o.outputDir)}">${esc(o.outputDir || "Not set")}</div>
            </div>
            <div class="set-row-ctrl">
              <button type="button" class="action-btn sm" id="btnSetPickDir">BROWSE</button>
              <button type="button" class="action-btn sm" id="btnSetOpenDir">OPEN</button>
            </div>
          </div>

          <div class="set-row">
            <div class="set-row-copy">
              <div class="set-row-title">Filename Template</div>
              <div class="set-row-desc">Audio-only auto-strips height tags cleanly</div>
            </div>
            <select class="dock-select set-select-fixed" id="setTplPreset">
              ${FILENAME_TEMPLATES.map(
                (t) => `<option value="${esc(t.id)}" ${o.filenameTemplate === t.id ? "selected" : ""}>${t.label}</option>`
              ).join("")}
            </select>
          </div>

          <div class="set-row">
            <div class="set-row-copy">
              <div class="set-row-title">Custom Output Pattern</div>
              <div class="set-row-desc">yt-dlp filename template tokens</div>
            </div>
            <input type="text" id="setTplCustom" class="studio-input set-input-sm" value="${esc(o.filenameTemplate)}" />
          </div>

          <div class="set-row">
            <div class="set-row-copy">
              <div class="set-row-title">Bandwidth Rate Limit</div>
              <div class="set-row-desc">Cap per-worker download throughput</div>
            </div>
            <select class="dock-select" id="setRateLimit" style="width:130px;flex-shrink:0">
              ${rateOpts
                .map((r) => `<option value="${r.id}" ${(o.rateLimit || "") === r.id ? "selected" : ""}>${r.label}</option>`)
                .join("")}
            </select>
          </div>
        </div>
      </div>
    `;

    container.querySelector("#btnEngRefresh")?.addEventListener("click", () => actions.refreshEngineStatus());
    container.querySelector("#btnEngInstallAll")?.addEventListener("click", () => actions.installEngine([]));
    container.querySelectorAll("[data-instbin]").forEach((btn) => {
      btn.addEventListener("click", () => actions.installEngine([btn.dataset.instbin]));
    });

    container.querySelector("#btnSaveBinDir")?.addEventListener("click", () => {
      const val = container.querySelector("#setCustomBinDir").value.trim() || null;
      actions.saveEngineOverrides({ customBinDir: val });
    });

    container.querySelector("#setThemeSelect")?.addEventListener("change", (ev) => {
      const id = ev.target.value;
      applyThemeToDocument(id);
      store.saveUiPref("theme", id);
    });

    container.querySelectorAll("[data-closeact]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const val = btn.dataset.closeact;
        store.saveUiPref(closePrefKey, val === "ask" ? null : val);
        render();
      });
    });

    container.querySelector("#togHotkeys")?.addEventListener("click", () => {
      store.saveUiPref("hotkeysEnabled", !(store.getUiPref("hotkeysEnabled", true) !== false));
      render();
    });

    container.querySelector("#btnCheckAppUpd")?.addEventListener("click", () => {
      actions.checkForUpdates(false);
    });
    container.querySelector("#btnInstallAppUpd")?.addEventListener("click", () => {
      actions.installAppUpdate();
    });

    container.querySelector("#btnSetPickDir")?.addEventListener("click", async () => {
      const picked = await actions.pickOutputFolder(store.options.outputDir);
      if (picked) store.updateOptions({ outputDir: picked });
    });
    container.querySelector("#btnSetOpenDir")?.addEventListener("click", () => {
      actions.openOutputFolder(store.options.outputDir);
    });
    container.querySelector("#setTplPreset")?.addEventListener("change", (ev) => {
      store.updateOptions({ filenameTemplate: ev.target.value });
    });
    container.querySelector("#setTplCustom")?.addEventListener("change", (ev) => {
      const v = ev.target.value.trim();
      if (v) store.updateOptions({ filenameTemplate: v });
    });
    container.querySelector("#setRateLimit")?.addEventListener("change", (ev) => {
      store.updateOptions({ rateLimit: ev.target.value || null });
    });
  }

  store.on("engine", render);
  store.on("engine-install", render);
  store.on("options", render);
  store.on("update", render);
  store.on("hydrated", render);
  render();
}
