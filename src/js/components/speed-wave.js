// Real-time Canvas throughput sparkline/waveform for the Output Deck
// Direct visual sibling of iD Interface's .dock-wave-section audio waveform monitor

export function createSpeedWave(container) {
  const canvas = document.createElement("canvas");
  canvas.className = "mix-wave-canvas";
  container.innerHTML = "";
  container.appendChild(canvas);

  const ctx = canvas.getContext("2d");
  const maxSamples = 64;
  const samples = new Array(maxSamples).fill(0);
  let peakRef = 4 * 1024 * 1024; // 4 MB/s baseline scale
  let accentHex = "#ec2f8c";
  let lastIdleKey = null;

  function setAccent(hex) {
    accentHex = hex || "#ec2f8c";
    lastIdleKey = null;
    draw(true);
  }

  function pushSpeed(bytesPerSec) {
    const bps = Math.max(0, Number(bytesPerSec) || 0);
    samples.shift();
    samples.push(bps);
    const localMax = Math.max(...samples, 2 * 1024 * 1024);
    peakRef = peakRef * 0.85 + localMax * 0.15;
    draw(false);
  }

  function draw(force = false) {
    // Pause canvas redraws whenever hidden, minimized, or inside a display:none pane/mode
    if (document.hidden || container.offsetParent === null) return;

    const rect = container.getBoundingClientRect();
    const w = Math.max(120, Math.floor(rect.width));
    const h = Math.max(40, Math.floor(rect.height));
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const isLightUi = document.documentElement.dataset.lightUi === "true";
    const isMono = document.documentElement.dataset.theme === "mono";
    const effectiveHex = isMono ? "#e4e4ea" : accentHex;

    // Skip redundant silent idle redraws at the exact same dimensions & theme
    const allZero = samples.every((v) => v <= 0);
    const idleKey = allZero ? `${w}x${h}@${dpr}:${effectiveHex}:${isLightUi}` : null;
    if (!force && idleKey && idleKey === lastIdleKey) return;
    lastIdleKey = idleKey;

    if (canvas.width !== w * dpr || canvas.height !== h * dpr) {
      canvas.width = w * dpr;
      canvas.height = h * dpr;
    }

    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, w, h);

    // Theme-aware subtle baseline grid (never invisible on light themes)
    ctx.strokeStyle = isLightUi ? "rgba(15, 20, 30, 0.08)" : "rgba(255, 255, 255, 0.05)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, h - 1);
    ctx.lineTo(w, h - 1);
    ctx.moveTo(0, Math.round(h * 0.5) + 0.5);
    ctx.lineTo(w, Math.round(h * 0.5) + 0.5);
    ctx.stroke();

    const stepX = w / (maxSamples - 1);
    const padTop = 6;
    const padBot = 3;
    const usableH = h - padTop - padBot;

    const pts = samples.map((val, idx) => {
      const norm = Math.min(1, val / Math.max(peakRef, 1024 * 1024));
      return {
        x: idx * stepX,
        y: h - padBot - norm * usableH,
      };
    });

    // Ambient gradient fill under curve
    const grad = ctx.createLinearGradient(0, padTop, 0, h);
    grad.addColorStop(0, hexAlpha(effectiveHex, isLightUi ? 0.3 : 0.42));
    grad.addColorStop(1, hexAlpha(effectiveHex, 0.02));

    ctx.beginPath();
    ctx.moveTo(pts[0].x, h - padBot);
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      if (i === 0) {
        ctx.lineTo(p.x, p.y);
      } else {
        const prev = pts[i - 1];
        const mx = (prev.x + p.x) * 0.5;
        ctx.quadraticCurveTo(prev.x, prev.y, mx, (prev.y + p.y) * 0.5);
      }
    }
    const last = pts[pts.length - 1];
    ctx.lineTo(last.x, last.y);
    ctx.lineTo(last.x, h - padBot);
    ctx.closePath();
    ctx.fillStyle = grad;
    ctx.fill();

    // Crisp studio trace line
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i++) {
      const prev = pts[i - 1];
      const p = pts[i];
      const mx = (prev.x + p.x) * 0.5;
      ctx.quadraticCurveTo(prev.x, prev.y, mx, (prev.y + p.y) * 0.5);
    }
    ctx.lineTo(last.x, last.y);
    ctx.strokeStyle = hexAlpha(effectiveHex, 0.92);
    ctx.lineWidth = 1.6;
    ctx.lineJoin = "round";
    ctx.stroke();

    ctx.restore();
  }

  const ro = new ResizeObserver(() => draw(false));
  ro.observe(container);
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) draw(true);
  });
  window.addEventListener("system-color-scheme-changed", () => draw(true));
  draw(true);

  return { pushSpeed, setAccent, draw: () => draw(true) };
}

function hexAlpha(hex, alpha) {
  const clean = String(hex || "#ffffff").replace("#", "");
  if (clean.length !== 6) return `rgba(255,255,255,${alpha})`;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return `rgba(${r},${g},${b},${alpha})`;
}
