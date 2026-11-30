// Precision dual-handle Clip / Time-Range scrubber with chapter tick markers

export function formatTimestamp(seconds) {
  const s = Math.max(0, Math.floor(Number(seconds) || 0));
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  const pad = (n) => String(n).padStart(2, "0");
  return `${pad(hrs)}:${pad(mins)}:${pad(secs)}`;
}

export function parseTimestamp(str) {
  if (!str) return null;
  const parts = String(str)
    .trim()
    .split(":")
    .map((p) => Number(p));
  if (parts.some((n) => !Number.isFinite(n) || n < 0)) return null;
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 1) return parts[0];
  return null;
}

export function renderClipSlider(container, { duration, startSec, endSec, chapters = [], onChange }) {
  const total = Math.max(1, Math.floor(Number(duration) || 0));
  let s = Math.max(0, Math.min(total - 1, Math.floor(startSec ?? 0)));
  let e = Math.max(s + 1, Math.min(total, Math.floor(endSec ?? total)));

  container.innerHTML = `
    <div class="clip-rail-wrap">
      <div class="clip-rail" id="clipRail">
        <div class="clip-rail-fill" id="clipRailFill"></div>
        <div class="clip-chapters-layer" id="clipChapters"></div>
        <button type="button" class="clip-handle" id="clipHandleStart" title="Drag Start Time"></button>
        <button type="button" class="clip-handle" id="clipHandleEnd" title="Drag End Time"></button>
      </div>
    </div>
  `;

  const rail = container.querySelector("#clipRail");
  const fill = container.querySelector("#clipRailFill");
  const chapLayer = container.querySelector("#clipChapters");
  const hStart = container.querySelector("#clipHandleStart");
  const hEnd = container.querySelector("#clipHandleEnd");

  if (chapters.length > 0 && duration > 0) {
    chapLayer.innerHTML = chapters
      .map((ch) => {
        const pct = Math.max(0, Math.min(100, (ch.startTime / total) * 100));
        return `<span class="clip-chap-tick" style="left:${pct.toFixed(2)}%" title="${escapeAttr(ch.title)} (${formatTimestamp(ch.startTime)})"></span>`;
      })
      .join("");
  }

  function syncVisual() {
    const pStart = (s / total) * 100;
    const pEnd = (e / total) * 100;
    fill.style.left = `${pStart}%`;
    fill.style.width = `${Math.max(0, pEnd - pStart)}%`;
    hStart.style.left = `${pStart}%`;
    hEnd.style.left = `${pEnd}%`;
  }

  function startDrag(which, downEvt) {
    downEvt.preventDefault();
    const move = (ev) => {
      const rect = rail.getBoundingClientRect();
      const norm = Math.max(0, Math.min(1, (ev.clientX - rect.left) / Math.max(1, rect.width)));
      const sec = Math.round(norm * total);
      if (which === "start") {
        s = Math.max(0, Math.min(e - 1, sec));
      } else {
        e = Math.min(total, Math.max(s + 1, sec));
      }
      syncVisual();
      onChange?.(s, e);
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  }

  hStart.addEventListener("pointerdown", (ev) => startDrag("start", ev));
  hEnd.addEventListener("pointerdown", (ev) => startDrag("end", ev));

  syncVisual();
}

function escapeAttr(s) {
  return String(s || "")
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;");
}
