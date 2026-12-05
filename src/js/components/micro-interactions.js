// Studio Micro-Interactions, FLIP Sliding Pills & Width-Locked Action Helpers
// Adapted directly from design-system/desktop-kit/app-helpers.js:
// - rAF-throttled radial hover spotlight tracking the mouse cursor (--mx / --my)
// - Theme-aware click confirmation flash on interactive controls (.is-clicked)
//   (switches intentionally excluded so spring glide + emerald halo never get stray rings)
// - GPU-composited sliding active pill on .top-nav-tabs and .seg-group with FLIP re-render memory
// - flashButton(), runButtonAction(), and wireUpdateCheckButton() width-locked confirmation helpers
// Strictly bypasses spotlights/flashes on macOS Liquid Glass so Apple HIG stays 100% pure.

const SPOTLIGHT_SEL =
  ".action-btn, .dock-cta-btn, .icon-btn, .telemetry-btn, .style-choice-btn, .qual-tile, .mini-pill, .dock-folder-btn, .chapter-chip, .tray-menu-item";

const CLICK_FLASH_SEL =
  ".action-btn, .dock-cta-btn, .icon-btn, .telemetry-btn, .style-choice-btn, .qual-tile, .mini-pill, .dock-folder-btn, .chapter-chip, .tray-menu-item";

const ACTIVE_PILL_ITEM_SEL = [
  ":scope > .seg-btn.active",
  ':scope > .seg-btn[aria-pressed="true"]',
  ':scope > .seg-btn[aria-selected="true"]',
  ":scope > .nav-item.active",
  ':scope > .nav-item[aria-pressed="true"]',
  ':scope > .nav-item[aria-selected="true"]',
].join(", ");

const PILL_GROUP_SEL = ".seg-group, .top-nav-tabs";
const PILL_FLIP_WINDOW_MS = 450;
const lastPillRects = new Map();
const groupSizeCache = new WeakMap();

let microReady = false;
let pillsReady = false;
let lastPointerX = null;
let lastPointerY = null;

function isLiquidGlassActive() {
  return document.documentElement.dataset.theme === "liquidglass";
}

function triggerClickPulse(el, clientX, clientY) {
  if (!el || el.disabled || el.classList.contains("no-flash")) return;
  if (clientX || clientY) {
    const rect = el.getBoundingClientRect();
    el.style.setProperty("--mx", `${(clientX - rect.left).toFixed(1)}px`);
    el.style.setProperty("--my", `${(clientY - rect.top).toFixed(1)}px`);
  } else {
    el.style.setProperty("--mx", "50%");
    el.style.setProperty("--my", "50%");
  }
  clearTimeout(el._uiClickFlashTimer);
  el.classList.remove("is-clicked");
  void el.offsetWidth;
  el.classList.add("is-clicked");
  el._uiClickFlashTimer = setTimeout(() => {
    el.classList.remove("is-clicked");
  }, 360);
}

function getPillGroupKey(group) {
  if (!group) return null;
  if (group.id) return `id:${group.id}`;
  if (group.dataset?.pillKey) return `key:${group.dataset.pillKey}`;
  const items = Array.from(group.querySelectorAll(":scope > .seg-btn, :scope > .nav-item"));
  if (!items.length) return null;
  const labels = items.map((el) => (el.textContent || "").trim()).join("|");
  const owner =
    group.closest("[id]")?.id ||
    group.closest(".studio-card, .topbar, .master-dock")?.className ||
    "root";
  return `auto:${owner}::${labels}`;
}

function measurePillItem(group, active) {
  const gRect = group.getBoundingClientRect();
  const aRect = active.getBoundingClientRect();
  if (aRect.width <= 0 || gRect.width <= 0) return null;
  return {
    left: Number((aRect.left - gRect.left - (group.clientLeft || 0)).toFixed(2)),
    top: Number((aRect.top - gRect.top - (group.clientTop || 0)).toFixed(2)),
    width: Number(aRect.width.toFixed(2)),
    height: Number(aRect.height.toFixed(2)),
  };
}

function recordPillRect(group) {
  if (!group || !group.isConnected) return null;
  const active = group.querySelector(ACTIVE_PILL_ITEM_SEL);
  if (!active) return null;
  const geom = measurePillItem(group, active);
  if (!geom) return null;
  const key = getPillGroupKey(group);
  const rect = {
    ...geom,
    ts: performance.now(),
  };
  if (key) {
    lastPillRects.set(key, rect);
    if (lastPillRects.size > 64) {
      const oldestKey = lastPillRects.keys().next().value;
      if (oldestKey !== undefined) lastPillRects.delete(oldestKey);
    }
  }
  return rect;
}

export function syncSlidingPill(group, instant = false) {
  if (!group || !group.isConnected) return;
  let pill = group.querySelector(":scope > .ui-seg-pill");
  let newlyCreated = false;
  if (!pill) {
    pill = document.createElement("span");
    pill.className = "ui-seg-pill";
    pill.setAttribute("aria-hidden", "true");
    group.insertBefore(pill, group.firstChild);
    group.dataset.hasPill = "true";
    newlyCreated = true;
  }

  const active = group.querySelector(ACTIVE_PILL_ITEM_SEL);
  const geom = active ? measurePillItem(group, active) : null;
  if (!geom) {
    pill.style.opacity = "0";
    return;
  }

  const { left: nextLeft, top: nextTop, width: nextWidth, height: nextHeight } = geom;
  const key = getPillGroupKey(group);

  // FLIP recovery: when a card/group was re-rendered via innerHTML right after click,
  // start the new pill at the remembered rect and glide fluidly to the newly active item.
  const prev = newlyCreated && key ? lastPillRects.get(key) : null;
  const canFlip =
    Boolean(prev) &&
    performance.now() - prev.ts <= PILL_FLIP_WINDOW_MS &&
    (Math.abs(prev.left - nextLeft) > 0.75 ||
      Math.abs(prev.top - nextTop) > 0.75 ||
      Math.abs(prev.width - nextWidth) > 0.75);

  if (canFlip) {
    pill.style.transition = "none";
    pill.style.width = `${prev.width}px`;
    pill.style.height = `${prev.height}px`;
    pill.style.transform = `translate3d(${prev.left}px, ${prev.top}px, 0)`;
    pill.style.opacity = "1";
    void pill.offsetWidth;
    pill.style.transition = "";
    pill.style.width = `${nextWidth}px`;
    pill.style.height = `${nextHeight}px`;
    pill.style.transform = `translate3d(${nextLeft}px, ${nextTop}px, 0)`;
    group._uiFlipUntil = performance.now() + 260;
  } else {
    const snap = instant || newlyCreated || pill.style.opacity === "0";
    if (snap) {
      pill.style.transition = "none";
    }
    pill.style.width = `${nextWidth}px`;
    pill.style.height = `${nextHeight}px`;
    pill.style.transform = `translate3d(${nextLeft}px, ${nextTop}px, 0)`;
    pill.style.opacity = "1";
    if (snap) {
      void pill.offsetWidth;
      pill.style.transition = "";
    }
  }

  if (key) {
    lastPillRects.set(key, {
      left: nextLeft,
      top: nextTop,
      width: nextWidth,
      height: nextHeight,
      ts: performance.now(),
    });
  }
}

export function syncAllSlidingPills(instant = true, root = document) {
  root?.querySelectorAll?.(PILL_GROUP_SEL).forEach((g) => syncSlidingPill(g, instant));
}

export function initSlidingPills() {
  if (pillsReady) return;
  pillsReady = true;

  const observed = new WeakSet();
  const resizeObs =
    typeof ResizeObserver !== "undefined"
      ? new ResizeObserver((entries) => {
          for (const entry of entries) {
            const g = entry.target;
            const prevSize = groupSizeCache.get(g);
            const w = Math.round(entry.contentRect.width);
            const h = Math.round(entry.contentRect.height);
            groupSizeCache.set(g, { w, h });
            if (w <= 0 || h <= 0) continue;
            const wasHidden = !prevSize || prevSize.w <= 0 || prevSize.h <= 0;
            if (!wasHidden && prevSize.w === w && prevSize.h === h) continue;
            if (!wasHidden && g._uiFlipUntil && performance.now() < g._uiFlipUntil) continue;
            syncSlidingPill(g, true);
          }
        })
      : null;

  const wireGroup = (group) => {
    if (!group || observed.has(group)) return;
    observed.add(group);
    syncSlidingPill(group, false);
    resizeObs?.observe(group);
  };

  document.querySelectorAll(PILL_GROUP_SEL).forEach((g) => {
    observed.add(g);
    syncSlidingPill(g, true);
    resizeObs?.observe(g);
  });

  // Snapshot ALL visible pill groups right before click handlers potentially re-render via innerHTML
  const snapshotBeforeInteract = () => {
    document.querySelectorAll(PILL_GROUP_SEL).forEach(recordPillRect);
  };
  document.addEventListener("pointerdown", snapshotBeforeInteract, true);
  document.addEventListener("click", snapshotBeforeInteract, true);

  if (typeof MutationObserver !== "undefined" && document.body) {
    const mutObs = new MutationObserver((muts) => {
      for (const m of muts) {
        if (
          m.type === "attributes" &&
          (m.attributeName === "class" ||
            m.attributeName === "aria-pressed" ||
            m.attributeName === "aria-selected")
        ) {
          const parent = m.target?.parentElement;
          if (parent?.matches?.(PILL_GROUP_SEL)) {
            syncSlidingPill(parent, false);
          }
        } else if (m.type === "childList") {
          for (const node of m.addedNodes) {
            if (node.nodeType !== 1) continue;
            if (node.matches?.(PILL_GROUP_SEL)) wireGroup(node);
            else node.querySelectorAll?.(PILL_GROUP_SEL).forEach(wireGroup);
          }
          if (m.target?.matches?.(PILL_GROUP_SEL)) {
            syncSlidingPill(m.target, false);
          }
        }
      }
    });
    mutObs.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["class", "aria-pressed", "aria-selected"],
    });
  }

  window.addEventListener("resize", () => {
    document.querySelectorAll(PILL_GROUP_SEL).forEach((g) => syncSlidingPill(g, true));
  });
}

export function initStudioMicroInteractions() {
  initSlidingPills();
  if (microReady) return;
  microReady = true;

  let pendingTarget = null;
  let pendingX = 0;
  let pendingY = 0;
  let moveRaf = 0;

  document.addEventListener(
    "pointermove",
    (e) => {
      lastPointerX = e.clientX;
      lastPointerY = e.clientY;
      if (isLiquidGlassActive()) return;
      const el = e.target?.closest?.(SPOTLIGHT_SEL);
      if (!el || el.disabled) return;
      pendingTarget = el;
      pendingX = e.clientX;
      pendingY = e.clientY;
      if (!moveRaf) {
        moveRaf = requestAnimationFrame(() => {
          moveRaf = 0;
          const target = pendingTarget;
          pendingTarget = null;
          if (!target || !target.isConnected || target.disabled) return;
          const rect = target.getBoundingClientRect();
          target.style.setProperty("--mx", `${(pendingX - rect.left).toFixed(1)}px`);
          target.style.setProperty("--my", `${(pendingY - rect.top).toFixed(1)}px`);
        });
      }
    },
    { passive: true }
  );

  document.addEventListener(
    "click",
    (e) => {
      if (e.clientX || e.clientY) {
        lastPointerX = e.clientX;
        lastPointerY = e.clientY;
      }
      if (isLiquidGlassActive()) return;
      const el = e.target?.closest?.(CLICK_FLASH_SEL);
      if (!el || el.disabled || el.classList.contains("no-flash")) return;
      triggerClickPulse(el, e.clientX, e.clientY);
      // If a view re-rendered DOM under the stationary cursor on click, re-seed spotlight coordinates
      requestAnimationFrame(() => {
        if (lastPointerX == null || lastPointerY == null || isLiquidGlassActive()) return;
        const under = document.elementFromPoint(lastPointerX, lastPointerY)?.closest?.(SPOTLIGHT_SEL);
        if (under && !under.disabled) {
          const rect = under.getBoundingClientRect();
          under.style.setProperty("--mx", `${(lastPointerX - rect.left).toFixed(1)}px`);
          under.style.setProperty("--my", `${(lastPointerY - rect.top).toFixed(1)}px`);
        }
      });
    },
    true
  );
}

/**
 * Sustained confirmation flash for primary actions (Save, Apply, Copy, Reset).
 * Locks button min-width while swapping temporary text so toolbars never jitter.
 */
export function flashButton(el, { tone = "ok", label = null, duration = 1100 } = {}) {
  if (!el) return;
  clearTimeout(el._uiSustainedFlashTimer);

  const toneClass =
    tone === "warn" ? "is-flash-warn" : tone === "danger" ? "is-flash-danger" : "is-flash-ok";

  el.classList.remove("is-flash-ok", "is-flash-warn", "is-flash-danger");
  el.classList.add(toneClass);
  if (!isLiquidGlassActive()) {
    triggerClickPulse(el, 0, 0);
  }

  if (label != null) {
    if (!el._uiFlashOrig) {
      el._uiFlashOrig = {
        text: el.textContent,
        minWidth: el.style.minWidth,
      };
      const w = Math.ceil(el.getBoundingClientRect().width);
      if (w > 0) el.style.minWidth = `${w}px`;
    }
    el.textContent = String(label);
  }

  if (duration > 0) {
    el._uiSustainedFlashTimer = setTimeout(() => {
      el.classList.remove("is-flash-ok", "is-flash-warn", "is-flash-danger");
      if (el._uiFlashOrig) {
        el.textContent = el._uiFlashOrig.text;
        el.style.minWidth = el._uiFlashOrig.minWidth;
        el._uiFlashOrig = null;
      }
    }, duration);
  }
}

/**
 * Run an async button action with width-locked pending -> confirmed/error feedback.
 */
export async function runButtonAction(
  btn,
  actionFn,
  {
    pendingLabel = "SAVING…",
    okLabel = "SAVED ✓",
    errLabel = "FAILED",
    okTone = "ok",
    errTone = "danger",
    duration = 1400,
    statusEl = null,
    statusPending = null,
    statusOk = null,
    statusErr = null,
  } = {}
) {
  if (!btn || btn.disabled) return { ok: false, skipped: true };
  clearTimeout(btn._uiSustainedFlashTimer);

  if (!btn._uiFlashOrig) {
    btn._uiFlashOrig = {
      text: btn.textContent,
      minWidth: btn.style.minWidth,
    };
    const w = Math.ceil(btn.getBoundingClientRect().width);
    if (w > 0) btn.style.minWidth = `${w}px`;
  }

  btn.disabled = true;
  btn.classList.remove("is-flash-ok", "is-flash-warn", "is-flash-danger");
  btn.textContent = pendingLabel;
  if (statusEl && statusPending != null) statusEl.textContent = statusPending;

  try {
    const value = await actionFn?.();
    btn.disabled = false;
    if (statusEl && statusOk != null) statusEl.textContent = statusOk;
    flashButton(btn, { tone: okTone, label: okLabel, duration });
    return { ok: true, value };
  } catch (error) {
    btn.disabled = false;
    if (statusEl && statusErr != null) {
      statusEl.textContent = typeof statusErr === "function" ? statusErr(error) : statusErr;
    }
    flashButton(btn, { tone: errTone, label: errLabel, duration });
    return { ok: false, error };
  }
}

/**
 * Wire a Settings "Software Updates" button with iD Interface's exact lifecycle:
 *   CHECK -> CHECKING… -> emerald green LATEST ✓ (auto-restores to CHECK)
 *                      -> or UPDATE vX.Y.Z -> UPDATING… (safe browser-fallback recovery)
 */
export function wireUpdateCheckButton(
  btn,
  {
    checkFn,
    onUpdateFn = null,
    statusEl = null,
    currentVersion = "",
    idleLabel = "CHECK",
    checkingLabel = "CHECKING…",
    latestLabel = "LATEST ✓",
    updatingLabel = "UPDATING…",
    confirmDuration = 2200,
  } = {}
) {
  if (!btn) return { reset() {}, syncExternalResult() {}, getLastResult: () => null };

  let lastResult = null;
  let restoreTimer = null;
  const origMinWidth = btn.style.minWidth;

  const lockWidth = () => {
    const w = Math.ceil(btn.getBoundingClientRect().width);
    if (w > 0) btn.style.minWidth = `${Math.max(w, 74)}px`;
  };

  const reset = () => {
    clearTimeout(restoreTimer);
    clearTimeout(btn._uiSustainedFlashTimer);
    btn.disabled = false;
    btn.classList.remove("is-flash-ok", "is-flash-warn", "is-flash-danger");
    btn.textContent = idleLabel;
    btn.style.minWidth = origMinWidth;
    btn._uiFlashOrig = null;
    lastResult = null;
  };

  const syncExternalResult = (res) => {
    if (!res || btn.disabled) return;
    lastResult = res;
    if (statusEl && res.message) statusEl.textContent = res.message;
    if (res.status === "available") {
      clearTimeout(restoreTimer);
      btn.textContent = res.latestVersion ? `UPDATE v${res.latestVersion}` : "UPDATE";
      btn.classList.remove("is-flash-warn", "is-flash-danger");
      btn.classList.add("is-flash-ok");
    }
  };

  btn.addEventListener("click", async () => {
    if (btn.disabled) return;
    clearTimeout(restoreTimer);
    clearTimeout(btn._uiSustainedFlashTimer);

    // Phase 2: An update was already found — clicking installs or opens release page
    if (lastResult?.status === "available" && onUpdateFn) {
      const updateBtnLabel = lastResult.latestVersion ? `UPDATE v${lastResult.latestVersion}` : "UPDATE";
      lockWidth();
      btn.disabled = true;
      btn.textContent = updatingLabel;
      if (statusEl && lastResult.latestVersion) {
        statusEl.textContent = `Downloading v${lastResult.latestVersion} & restarting…`;
      }
      const restoreUpdateReady = (openedBrowser = false) => {
        clearTimeout(restoreTimer);
        btn.disabled = false;
        btn.textContent = updateBtnLabel;
        btn.classList.add("is-flash-ok");
        if (openedBrowser && statusEl && lastResult.latestVersion) {
          statusEl.textContent = `Opened v${lastResult.latestVersion} download page in browser`;
        }
      };
      try {
        const outcome = await onUpdateFn(lastResult);
        if (outcome === "browser" || outcome === "error") {
          restoreUpdateReady(outcome === "browser");
        } else {
          // Safety fallback so button is NEVER stuck disabled on "UPDATING…"
          restoreTimer = setTimeout(() => restoreUpdateReady(false), 3500);
        }
      } catch {
        restoreUpdateReady(true);
      }
      return;
    }

    // Phase 1: Check for updates
    lockWidth();
    btn.disabled = true;
    btn.classList.remove("is-flash-ok", "is-flash-warn", "is-flash-danger");
    btn.textContent = checkingLabel;
    if (statusEl) {
      statusEl.textContent = currentVersion
        ? `Checking releases (current v${currentVersion})…`
        : "Checking for updates…";
    }

    let res;
    try {
      res = (await checkFn?.()) || { status: "error", message: "Update check failed" };
    } catch {
      res = { status: "error", message: "Offline or unable to reach update server" };
    }

    lastResult = res;
    btn.disabled = false;
    if (statusEl && res.message) statusEl.textContent = res.message;

    if (res.status === "available") {
      btn.textContent = res.latestVersion ? `UPDATE v${res.latestVersion}` : "UPDATE";
      btn.classList.add("is-flash-ok");
      if (!isLiquidGlassActive()) triggerClickPulse(btn, 0, 0);
    } else if (res.status === "up_to_date") {
      btn.textContent = latestLabel;
      btn.classList.add("is-flash-ok");
      if (!isLiquidGlassActive()) triggerClickPulse(btn, 0, 0);
      restoreTimer = setTimeout(() => {
        btn.classList.remove("is-flash-ok");
        btn.textContent = idleLabel;
        btn.style.minWidth = origMinWidth;
      }, confirmDuration);
    } else {
      const isUnconf = res.status === "unconfigured";
      btn.textContent = isUnconf ? "NO REPO" : "OFFLINE";
      btn.classList.add(isUnconf ? "is-flash-warn" : "is-flash-danger");
      if (!isLiquidGlassActive()) triggerClickPulse(btn, 0, 0);
      restoreTimer = setTimeout(() => {
        btn.classList.remove("is-flash-warn", "is-flash-danger");
        btn.textContent = idleLabel;
        btn.style.minWidth = origMinWidth;
      }, confirmDuration);
    }
  });

  return {
    reset,
    syncExternalResult,
    getLastResult: () => lastResult,
  };
}
