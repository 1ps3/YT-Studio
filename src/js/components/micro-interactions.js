// Studio Micro-Interactions & GPU Sliding Pills (adapted from design-system/desktop-kit/app-helpers.js)
// - rAF-throttled radial hover spotlight tracking the mouse cursor (--mx / --my)
// - Theme-aware click confirmation flash on interactive controls (.is-clicked)
// - GPU-composited sliding active pill on .top-nav-tabs and .seg-group
// Strictly bypasses spotlights/flashes on macOS Liquid Glass so Apple HIG stays 100% pure.

const SPOTLIGHT_SEL =
  ".action-btn, .dock-cta-btn, .icon-btn, .telemetry-btn, .style-choice-btn, .qual-tile, .mini-pill, .dock-folder-btn, .chapter-chip";

const CLICK_FLASH_SEL =
  ".action-btn, .dock-cta-btn, .icon-btn, .telemetry-btn, .style-choice-btn, .qual-tile, .mini-pill, .dock-folder-btn, .chapter-chip";

let microReady = false;
let pillsReady = false;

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

function syncSlidingPill(group, instant = false) {
  if (!group || !group.isConnected) return;
  let pill = group.querySelector(":scope > .ui-seg-pill");
  if (!pill) {
    pill = document.createElement("span");
    pill.className = "ui-seg-pill";
    pill.setAttribute("aria-hidden", "true");
    group.insertBefore(pill, group.firstChild);
    group.dataset.hasPill = "true";
    instant = true;
  }
  const active = group.querySelector(":scope > .seg-btn.active, :scope > .nav-item.active");
  if (!active || active.offsetWidth <= 0) {
    pill.style.opacity = "0";
    return;
  }
  if (instant) {
    pill.style.transition = "none";
  }
  pill.style.width = `${active.offsetWidth}px`;
  pill.style.transform = `translateX(${active.offsetLeft}px)`;
  pill.style.opacity = "1";
  if (instant) {
    void pill.offsetWidth;
    pill.style.transition = "";
  }
}

export function initSlidingPills() {
  if (pillsReady) return;
  pillsReady = true;

  const observed = new WeakSet();
  const resizeObs =
    typeof ResizeObserver !== "undefined"
      ? new ResizeObserver((entries) => {
          for (const entry of entries) {
            syncSlidingPill(entry.target, true);
          }
        })
      : null;

  const wireGroup = (group) => {
    if (!group || observed.has(group)) return;
    observed.add(group);
    syncSlidingPill(group, true);
    resizeObs?.observe(group);
  };

  document.querySelectorAll(".seg-group, .top-nav-tabs").forEach(wireGroup);

  if (typeof MutationObserver !== "undefined" && document.body) {
    const mutObs = new MutationObserver((muts) => {
      for (const m of muts) {
        if (m.type === "attributes" && m.attributeName === "class") {
          const parent = m.target?.parentElement;
          if (parent?.matches?.(".seg-group, .top-nav-tabs")) {
            syncSlidingPill(parent, false);
          }
        } else if (m.type === "childList") {
          for (const node of m.addedNodes) {
            if (node.nodeType !== 1) continue;
            if (node.matches?.(".seg-group, .top-nav-tabs")) wireGroup(node);
            else node.querySelectorAll?.(".seg-group, .top-nav-tabs").forEach(wireGroup);
          }
          if (m.target?.matches?.(".seg-group, .top-nav-tabs")) {
            syncSlidingPill(m.target, true);
          }
        }
      }
    });
    mutObs.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["class"],
    });
  }

  window.addEventListener("resize", () => {
    document.querySelectorAll(".seg-group, .top-nav-tabs").forEach((g) => syncSlidingPill(g, true));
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
      if (isLiquidGlassActive()) return;
      const el = e.target?.closest?.(CLICK_FLASH_SEL);
      if (!el || el.disabled || el.classList.contains("no-flash")) return;
      triggerClickPulse(el, e.clientX, e.clientY);
    },
    true
  );
}
