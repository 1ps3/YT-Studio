// Centralized reactive frontend state store for YT Studio

const { invoke } = window.__TAURI__.core;

export const DEFAULT_OPTIONS = {
  style: "video_audio",
  qualityPreset: "1080",
  fpsCap: null,
  container: "mp4",
  codecProfile: "universal_h264",
  audioBitrate: "320K",
  customVideoFormatId: null,
  customAudioFormatId: null,
  trimEnabled: false,
  trimStart: null,
  trimEnd: null,
  forceKeyframes: false,
  subtitlesMode: "off",
  subtitlesLangs: "en",
  subtitlesAuto: false,
  chaptersMode: "embed",
  sponsorblockMode: "off",
  sponsorblockCats: ["sponsor"],
  embedThumbnail: true,
  embedMetadata: true,
  cookiesSource: { type: "off" },
  outputDir: "",
  filenameTemplate: "%(title)s [%(height)sp].%(ext)s",
  rateLimit: null,
};

export const FILENAME_TEMPLATES = [
  { id: "%(title)s [%(height)sp].%(ext)s", label: "Title [1080p]" },
  { id: "%(title)s.%(ext)s", label: "Title Only" },
  { id: "%(uploader)s - %(title)s.%(ext)s", label: "Channel - Title" },
  { id: "%(upload_date>%Y-%m-%d)s - %(title)s.%(ext)s", label: "Date - Title" },
  { id: "%(playlist_index)02d - %(title)s.%(ext)s", label: "Playlist Index - Title" },
];

export function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return "—";
  const units = ["B", "KB", "MB", "GB", "TB"];
  let idx = 0;
  let val = bytes;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx++;
  }
  return `${val >= 100 || idx === 0 ? val.toFixed(0) : val.toFixed(1)} ${units[idx]}`;
}

export function formatSpeed(bps) {
  if (!Number.isFinite(bps) || bps <= 0) return "—";
  return `${formatBytes(bps)}/s`;
}

export function formatDuration(secs) {
  if (!Number.isFinite(secs) || secs <= 0) return "—";
  const s = Math.floor(secs);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  const pad = (n) => String(n).padStart(2, "0");
  return h > 0 ? `${h}:${pad(m)}:${pad(r)}` : `${m}:${pad(r)}`;
}

export function formatEta(secs) {
  if (!Number.isFinite(secs) || secs < 0) return "—";
  return formatDuration(secs);
}

export function detectPlatform(url) {
  const s = String(url || "").trim();
  if (!s) return null;
  const low = s.toLowerCase();

  if (/^spotify:(?:track|album|playlist):/i.test(s) || /(?:^|\/\/)open\.spotify\.com\//i.test(low)) {
    const isCol = low.includes("/playlist/") || low.includes("/album/") || low.startsWith("spotify:album:") || low.startsWith("spotify:playlist:");
    return {
      id: "spotify",
      label: "SPOTIFY",
      badgeClass: "accent-ok",
      audioOnly: true,
      hint: isCol
        ? "SPOTIFY COLLECTION · INSPECT TO PICK TRACKS OR QUICK ADD ALL"
        : "SPOTIFY TRACK · MATCHES OFFICIAL AUDIO VIA YOUTUBE",
    };
  }
  if (/(?:^|\/\/)(?:music|itunes)\.apple\.com\//i.test(low)) {
    const isTrack = low.includes("/song/") || /[?&]i=\d+/i.test(low);
    return {
      id: "apple_music",
      label: "APPLE MUSIC",
      badgeClass: "accent-pink",
      audioOnly: true,
      hint: isTrack
        ? "APPLE MUSIC TRACK · MATCHES OFFICIAL AUDIO VIA YOUTUBE"
        : "APPLE MUSIC ALBUM · INSPECT TO PICK TRACKS OR QUICK ADD ALL",
    };
  }
  if (/(?:^|\/\/)(?:m\.|on\.)?(?:soundcloud\.com|snd\.sc)\//i.test(low)) {
    return {
      id: "soundcloud",
      label: "SOUNDCLOUD",
      badgeClass: "accent-amber",
      audioOnly: true,
      hint: low.includes("/sets/")
        ? "SOUNDCLOUD SET · CLICK INSPECT TO PICK TRACKS"
        : "SOUNDCLOUD AUDIO · AUTO-SWITCHED TO AUDIO ONLY",
    };
  }
  if (/(?:^|\/\/)[^/]+\.bandcamp\.com\//i.test(low)) {
    return {
      id: "bandcamp",
      label: "BANDCAMP",
      badgeClass: "accent-teal",
      audioOnly: true,
      hint: low.includes("/album/")
        ? "BANDCAMP ALBUM · CLICK INSPECT TO PICK TRACKS"
        : "BANDCAMP AUDIO · AUTO-SWITCHED TO AUDIO ONLY",
    };
  }
  if (/(?:^|\/\/)(?:www\.)?(?:mixcloud\.com|audiomack\.com)\//i.test(low)) {
    return {
      id: "mixcloud",
      label: low.includes("audiomack") ? "AUDIOMACK" : "MIXCLOUD",
      badgeClass: "accent-teal",
      audioOnly: true,
      hint: "AUDIO PLATFORM · AUTO-SWITCHED TO AUDIO ONLY",
    };
  }
  if (/(?:^|\/\/)(?:www\.|m\.|music\.)?(?:youtube\.com|youtu\.be)\//i.test(low)) {
    return {
      id: "youtube",
      label: low.includes("music.youtube.com") ? "YT MUSIC" : "YOUTUBE",
      badgeClass: "accent-pink",
      audioOnly: false,
      hint: low.includes("list=")
        ? "YOUTUBE PLAYLIST · CLICK INSPECT TO PICK ITEMS"
        : "YOUTUBE · VIDEO, SHORTS, OR AUDIO",
    };
  }
  if (/(?:^|\/\/)(?:www\.|m\.|vm\.|vt\.)?tiktok\.com\//i.test(low)) {
    return {
      id: "tiktok",
      label: "TIKTOK",
      badgeClass: "accent-purple",
      audioOnly: false,
      hint: "TIKTOK VIDEO · WATERMARK-FREE CAPTURE VIA YT-DLP",
    };
  }
  if (/(?:^|\/\/)(?:www\.|m\.)?(?:instagram\.com|instagr\.am)\//i.test(low)) {
    return {
      id: "instagram",
      label: "INSTAGRAM",
      badgeClass: "accent-pink",
      audioOnly: false,
      hint: "INSTAGRAM REEL / POST · USE BROWSER COOKIES FOR STORIES OR PRIVATE",
    };
  }
  if (/(?:^|\/\/)(?:www\.|m\.|mobile\.)?(?:x\.com|twitter\.com)\//i.test(low)) {
    return {
      id: "x",
      label: "X / TWITTER",
      badgeClass: "",
      audioOnly: false,
      hint: "X / TWITTER VIDEO OR CLIP DETECTED",
    };
  }
  if (/(?:^|\/\/)(?:www\.|m\.|clips\.)?twitch\.tv\//i.test(low)) {
    return {
      id: "twitch",
      label: "TWITCH",
      badgeClass: "accent-purple",
      audioOnly: false,
      hint: "TWITCH CLIP / VOD DETECTED · USE TRIM FOR LONG VODS",
    };
  }
  if (/(?:^|\/\/)(?:www\.|old\.|v\.)?(?:reddit\.com|redd\.it)\//i.test(low)) {
    return {
      id: "reddit",
      label: "REDDIT",
      badgeClass: "accent-amber",
      audioOnly: false,
      hint: "REDDIT VIDEO DETECTED · AUTO-MUXES AUDIO + VIDEO",
    };
  }
  if (/(?:^|\/\/)(?:www\.|player\.)?vimeo\.com\//i.test(low)) {
    return {
      id: "vimeo",
      label: "VIMEO",
      badgeClass: "accent-teal",
      audioOnly: false,
      hint: "VIMEO VIDEO DETECTED",
    };
  }
  if (/(?:^|\/\/)(?:www\.|m\.)?(?:bilibili\.com|b23\.tv)\//i.test(low)) {
    return {
      id: "bilibili",
      label: "BILIBILI",
      badgeClass: "accent-teal",
      audioOnly: false,
      hint: "BILIBILI VIDEO DETECTED",
    };
  }
  if (/(?:^|\/\/)(?:www\.|m\.)?(?:facebook\.com|fb\.watch)\//i.test(low)) {
    return {
      id: "facebook",
      label: "FACEBOOK",
      badgeClass: "",
      audioOnly: false,
      hint: "FACEBOOK VIDEO / REEL DETECTED",
    };
  }
  if (/^https?:\/\//i.test(low)) {
    return {
      id: "web",
      label: "WEB MEDIA",
      badgeClass: "",
      audioOnly: false,
      hint: "DIRECT WEB MEDIA URL · SUPPORTED BY YT-DLP (1,000+ SITES)",
    };
  }
  return null;
}

export function isSoundCloudUrl(url) {
  return detectPlatform(url)?.id === "soundcloud";
}

export function isSpotifyUrl(url) {
  return detectPlatform(url)?.id === "spotify";
}

export function isAppleMusicUrl(url) {
  return detectPlatform(url)?.id === "apple_music";
}

export function isAudioPlatformUrl(url) {
  return Boolean(detectPlatform(url)?.audioOnly);
}

export function extractUrls(text) {
  const out = [];
  const raw = String(text || "")
    .replace(/(?<!^)(https?:\/\/)/gi, "\n$1")
    .replace(/(?<!^)(spotify:(?:track|album|playlist):)/gi, "\n$1");
  const matches = raw.match(/(?:https?:\/\/[^\s"'<>(),\]]+|spotify:(?:track|album|playlist):[a-zA-Z0-9]+)/gi) || [];
  for (const m of matches) {
    const clean = m.replace(/[.,;!?]+$/g, "");
    if (clean && !out.includes(clean)) {
      out.push(clean);
    }
  }
  return out;
}

const UNSAFE_KEYS = new Set(["__proto__", "constructor", "prototype"]);

function sanitizePatch(obj) {
  if (!obj || typeof obj !== "object") return {};
  const clean = {};
  for (const [k, v] of Object.entries(obj)) {
    if (!UNSAFE_KEYS.has(k)) clean[k] = v;
  }
  return clean;
}

class StudioStore {
  constructor() {
    this.options = { ...DEFAULT_OPTIONS };
    this.uiPrefs = {};
    this._hydrated = false;
    this._pendingUiPrefs = {};
    this._seenEngineEvent = false;
    this._seenQueueEvent = false;
    this._seenHistoryEvent = false;
    this.engineOverrides = { customBinDir: null };
    this.engineStatus = null;
    this.engineInstallState = null; // { running, component, stage, percent, message }
    this.inspected = null;
    this.inspecting = false;
    this.inspectError = null;
    this.selectedPlaylistUrls = new Set();
    this.urlInput = "";
    this.queue = {
      jobs: [],
      maxConcurrent: 2,
      activeCount: 0,
      queuedCount: 0,
      aggregateSpeedBps: 0,
    };
    this.history = [];
    this.activeTab = "capture";
    this.listeners = new Map();
    this._saveOptsTimer = null;
    this._savePrefsTimer = null;
  }

  on(event, fn) {
    if (!this.listeners.has(event)) this.listeners.set(event, new Set());
    this.listeners.get(event).add(fn);
    return () => this.listeners.get(event)?.delete(fn);
  }

  emit(event, payload) {
    const set = this.listeners.get(event);
    if (!set) return;
    for (const fn of set) {
      try {
        fn(payload);
      } catch (err) {
        console.error(`[store:${event}]`, err);
      }
    }
  }

  getUiPref(key, fallback = undefined) {
    return Object.prototype.hasOwnProperty.call(this.uiPrefs, key)
      ? this.uiPrefs[key]
      : fallback;
  }

  saveUiPref(key, value) {
    if (typeof key !== "string" || UNSAFE_KEYS.has(key)) return;
    this.uiPrefs = { ...this.uiPrefs, [key]: value };
    this.emit("prefs", this.uiPrefs);
    if (!this._hydrated) {
      // Buffer pre-hydration changes so startup never wipes saved disk prefs
      this._pendingUiPrefs[key] = value;
      return;
    }
    clearTimeout(this._savePrefsTimer);
    this._savePrefsTimer = setTimeout(() => {
      invoke("save_ui_prefs", { prefs: this.uiPrefs }).catch(() => {});
    }, 120);
  }

  updateOptions(patch, persist = true) {
    const safePatch = sanitizePatch(patch);
    const prevStyle = this.options.style;
    const next = { ...this.options, ...safePatch };

    // Keep container consistent when switching between AudioOnly and Video styles
    if (safePatch.style && safePatch.style !== prevStyle && !safePatch.container) {
      if (safePatch.style === "audio_only") {
        if (!["mp3", "flac", "wav", "m4a", "opus"].includes(next.container)) {
          next.container = "mp3";
        }
      } else if (!["mp4", "mkv", "webm"].includes(next.container)) {
        next.container = "mp4";
      }
    }

    this.options = next;
    this.emit("options", this.options);

    if (persist) {
      clearTimeout(this._saveOptsTimer);
      this._saveOptsTimer = setTimeout(() => {
        invoke("save_default_options", { options: this.options }).catch(() => {});
      }, 200);
    }
  }

  setEngineStatus(status, fromLiveEvent = false) {
    if (fromLiveEvent) this._seenEngineEvent = true;
    this.engineStatus = status;
    this.emit("engine", status);
  }

  setEngineInstallState(st) {
    this.engineInstallState = st;
    this.emit("engine-install", st);
  }

  setQueue(snapshot, fromLiveEvent = false) {
    if (fromLiveEvent) this._seenQueueEvent = true;
    this.queue = snapshot || this.queue;
    this.emit("queue", this.queue);
  }

  setHistory(items, fromLiveEvent = false) {
    if (fromLiveEvent) this._seenHistoryEvent = true;
    this.history = Array.isArray(items) ? items : [];
    this.emit("history", this.history);
  }

  setInspected(media, error = null) {
    this.inspected = media;
    this.inspectError = error;
    this.selectedPlaylistUrls = new Set();
    if (media?.kind === "playlist" && Array.isArray(media.entries)) {
      for (const e of media.entries) this.selectedPlaylistUrls.add(e.url);
    }
    if (media?.kind === "video") {
      // Pre-select best video + audio format IDs for Expert Stream Picker convenience
      const bestV = media.videoStreams?.[0]?.formatId || null;
      const bestA = media.audioStreams?.[0]?.formatId || null;
      this.options = {
        ...this.options,
        customVideoFormatId: bestV,
        customAudioFormatId: bestA,
        trimEnabled: false,
        trimStart: "00:00:00",
        trimEnd: media.duration ? formatHms(media.duration) : null,
      };
      this.emit("options", this.options);
    }
    this.emit("inspected", { media, error });
  }

  setInspecting(flag) {
    this.inspecting = Boolean(flag);
    this.emit("inspecting", this.inspecting);
  }

  setUrlInput(val) {
    this.urlInput = String(val ?? "");
    const urls = extractUrls(this.urlInput);
    if (urls.length > 0 && urls.every((u) => isAudioPlatformUrl(u)) && this.options.style !== "audio_only") {
      this.updateOptions({ style: "audio_only" });
    }
    if (urls.length > 1 && this.inspected) {
      this.inspected = null;
      this.inspectError = null;
      this.selectedPlaylistUrls.clear();
      this.emit("inspected", { media: null, error: null });
    }
    this.emit("url-input", { value: this.urlInput, urls });
  }

  setActiveTab(tab) {
    if (!tab || this.activeTab === tab) return;
    this.activeTab = tab;
    this.emit("tab", tab);
  }

  async hydrate() {
    const [cfg, eng, q, hist] = await Promise.all([
      invoke("get_config").catch(() => null),
      invoke("get_engine_status").catch(() => null),
      invoke("get_queue_state").catch(() => null),
      invoke("get_history").catch(() => []),
    ]);

    if (cfg) {
      const loaded = cfg.uiPrefs && typeof cfg.uiPrefs === "object" ? sanitizePatch(cfg.uiPrefs) : {};
      const hasPending = Object.keys(this._pendingUiPrefs).length > 0;
      this.uiPrefs = { ...loaded, ...this._pendingUiPrefs };
      this._pendingUiPrefs = {};
      this._hydrated = true;
      if (hasPending) {
        invoke("save_ui_prefs", { prefs: this.uiPrefs }).catch(() => {});
      }
      this.engineOverrides = cfg.engineOverrides || { customBinDir: null };
      if (cfg.defaultOptions) {
        this.options = { ...DEFAULT_OPTIONS, ...sanitizePatch(cfg.defaultOptions) };
      }
      if (q) q.maxConcurrent = cfg.maxConcurrent || q.maxConcurrent || 2;
    } else {
      this._hydrated = true;
    }
    // Never overwrite fresher live events that arrived while initial invoke() calls were in-flight
    if (eng && !this._seenEngineEvent) this.setEngineStatus(eng);
    if (q && !this._seenQueueEvent) this.setQueue(q);
    if (!this._seenHistoryEvent) this.setHistory(hist);
    this.emit("hydrated", this);
    this.emit("options", this.options);
  }

  async inspectUrl(rawUrl) {
    const urls = extractUrls(rawUrl);
    const target = urls[0] || String(rawUrl || "").trim();
    if (!target) {
      this.setInspected(null, "Paste a media URL first.");
      return null;
    }
    this.setInspecting(true);
    this.inspectError = null;
    try {
      const media = await invoke("inspect_media", {
        url: target,
        cookiesSource: this.options.cookiesSource || { type: "off" },
      });
      this.setInspected(media, null);
      return media;
    } catch (err) {
      this.setInspected(null, String(err));
      return null;
    } finally {
      this.setInspecting(false);
    }
  }

  async enqueueCurrentSelection() {
    const opts = { ...this.options };

    // Case 1: Multiple URLs pasted in batch box (always takes precedence over stale single/playlist inspection)
    const urls = extractUrls(this.urlInput);
    if (urls.length > 1) {
      const items = urls.map((url) => ({
        url,
        title: null,
        uploader: null,
        thumbnail: null,
        duration: null,
        options: { ...opts, trimEnabled: false },
      }));
      const snap = await invoke("enqueue_downloads", { items });
      this.setQueue(snap);
      return items.length;
    }

    // Case 2: Inspected playlist with checked entries
    if (this.inspected?.kind === "playlist") {
      const chosen = (this.inspected.entries || []).filter((e) =>
        this.selectedPlaylistUrls.has(e.url)
      );
      if (chosen.length === 0) {
        throw new Error("Select at least one playlist item to download.");
      }
      const items = chosen.map((e) => ({
        url: e.url,
        title: e.title,
        uploader: e.uploader || this.inspected.uploader,
        thumbnail: e.thumbnail || this.inspected.thumbnail,
        duration: e.duration,
        options: { ...opts, trimEnabled: false },
      }));
      const snap = await invoke("enqueue_downloads", { items });
      this.setQueue(snap);
      return items.length;
    }

    // Case 3: Inspected single video
    if (this.inspected?.kind === "video") {
      const items = [
        {
          url: this.inspected.url,
          title: this.inspected.title,
          uploader: this.inspected.uploader,
          thumbnail: this.inspected.thumbnail,
          duration: this.inspected.duration,
          options: opts,
        },
      ];
      const snap = await invoke("enqueue_downloads", { items });
      this.setQueue(snap);
      return 1;
    }

    // Case 4: Raw single URL pasted without inspecting first
    const single = urls[0] || String(this.urlInput || "").trim();
    if (!single) {
      throw new Error("Paste a media URL first.");
    }
    const items = [
      {
        url: single,
        title: null,
        uploader: null,
        thumbnail: null,
        duration: null,
        options: opts,
      },
    ];
    const snap = await invoke("enqueue_downloads", { items });
    this.setQueue(snap);
    return 1;
  }

  getSummaryBadge() {
    const o = this.options;
    if (o.style === "audio_only") {
      const c = String(o.container || "mp3").toUpperCase();
      if (c === "FLAC" || c === "WAV") return `${c} · LOSSLESS`;
      const br = o.audioBitrate === "0" ? "VBR" : o.audioBitrate;
      return `${c} · ${br}`;
    }
    const prefix = o.style === "video_only" ? "MUTED · " : "";
    if (o.codecProfile === "custom_stream") {
      const v = o.customVideoFormatId || "AUTO";
      const a = o.style === "video_only" ? "" : `+${o.customAudioFormatId || "AUTO"}`;
      return `${prefix}STREAM ${v}${a} · ${String(o.container || "mp4").toUpperCase()}`;
    }
    const q = o.qualityPreset === "best" ? "BEST" : `${o.qualityPreset}P`;
    const fps = o.fpsCap ? `${o.fpsCap}` : "";
    const codec = o.codecProfile === "universal_h264" ? "H.264" : "AV1/VP9";
    return `${prefix}${q}${fps} · ${String(o.container || "mp4").toUpperCase()} · ${codec}`;
  }
}

function formatHms(secs) {
  const s = Math.max(0, Math.floor(Number(secs) || 0));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  const pad = (n) => String(n).padStart(2, "0");
  return `${pad(h)}:${pad(m)}:${pad(r)}`;
}

export const store = new StudioStore();
