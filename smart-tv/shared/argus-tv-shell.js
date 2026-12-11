(function () {
  var DEAD_LINK_TTL_MS = 15 * 60 * 1000;

  var DEFAULT_SETTINGS = {
    autoPlayBestStream: true,
    autoPlayNextEpisode: true,
    keepSourceNextEpisode: true,
    resumePlayback: true,
    resumeMicroRewind: true,
    defaultPlaybackSpeed: 1.0,
    seekBackStepSec: 10,
    seekForwardStepSec: 10,
    bestLinkScoring: true,
    deadLinkDemotion: true,
    streamMirrorFailover: true,
    hideZeroSeederStreams: true,
    preferredReleaseGroups: "",
    preferredHosts: "",
    addonTimeoutSec: 30,
    streamFilterLevel: "strict",
    debridFailover: true,
    rdKey: "",
    tbKey: "",
    adKey: "",
    pmKey: "",
    preferredSubLangs: "English",
    preferredAudioLangs: "English,Japanese",
    subtitlesOffByDefault: false,
    subFontSize: 32,
    audioNormalize: false,
    audioNightMode: false,
    region: "US",
    hideSpoilers: false,
    hideWatchedInCatalogs: false,
    showImdbBadge: true,
    showQualityBadge: true,
    reduceMotion: false,
    dataSaverMode: "off",
    blockTrackers: true
  };

  function loadSettings() {
    var out = Object.assign({}, DEFAULT_SETTINGS);
    try {
      var saved = JSON.parse(localStorage.getItem("argus.tv.settings") || "{}");
      if (saved && typeof saved === "object") {
        Object.keys(DEFAULT_SETTINGS).forEach(function (k) {
          if (saved[k] !== undefined) out[k] = saved[k];
        });
      }
    } catch (_) {}
    if (localStorage.getItem("argus.tv.autoPlayBestStream") === "false") out.autoPlayBestStream = false;
    if (localStorage.getItem("argus.tv.autoPlayNextEpisode") === "false") out.autoPlayNextEpisode = false;
    return out;
  }

  var loadedSettings = loadSettings();

  var state = {
    companionUrl: localStorage.getItem("argus.tv.companionUrl") || "",
    addonUrls: (function () {
      try {
        var arr = JSON.parse(localStorage.getItem("argus.tv.addons") || "[]");
        if (Array.isArray(arr) && arr.length > 0) return arr;
      } catch (_) {}
      return ["https://v3-cinemeta.strem.io"];
    })(),
    addonManifests: {},
    addonCatalogRows: [],
    settings: loadedSettings,
    autoPlayBestStream: loadedSettings.autoPlayBestStream,
    autoPlayNextEpisode: loadedSettings.autoPlayNextEpisode,
    deadLinkCache: {},
    movies: [],
    series: [],
    progressById: (function () { try { return JSON.parse(localStorage.getItem("argus.tv.progress") || "{}"); } catch (_) { return {}; } })(),
    watchlistIds: (function () { try { var arr = JSON.parse(localStorage.getItem("argus.tv.watchlist") || "[]"); return Array.isArray(arr) ? arr : []; } catch (_) { return []; } })(),
    activeTab: "home",
    activeSettingsCategory: "playback",
    ambientColor: null,
    searchQuery: "",
    searchResults: [],
    heroIndex: 0,
    focusedRow: 0,
    focusedCol: 0,
    activeItem: null,
    activeDetail: null,
    selectedSeason: null,
    playingTitle: "",
    streamPicker: null,
    activePlayback: null,
    isResolvingStreams: false,
    initialHeroFocused: true,
    focusZone: "hero",
    focusedNavIdx: 0,
    focusedHeroIdx: 0,
    pageSpec: null,
    statusMessage: ""
  };

  function el(id) { return document.getElementById(id); }

  function normalizeAddonBase(url) {
    var s = String(url || "").trim();
    s = s.replace(/\/manifest\.json$/i, "");
    s = s.replace(/\/+$/, "");
    return s;
  }

  function saveAddons() {
    try { localStorage.setItem("argus.tv.addons", JSON.stringify(state.addonUrls)); } catch (_) {}
  }

  function saveSettings() {
    state.autoPlayBestStream = Boolean(state.settings.autoPlayBestStream);
    state.autoPlayNextEpisode = Boolean(state.settings.autoPlayNextEpisode);
    try {
      localStorage.setItem("argus.tv.settings", JSON.stringify(state.settings));
      localStorage.setItem("argus.tv.autoPlayBestStream", state.autoPlayBestStream ? "true" : "false");
      localStorage.setItem("argus.tv.autoPlayNextEpisode", state.autoPlayNextEpisode ? "true" : "false");
    } catch (_) {}
  }

  function saveAutoplayPrefs() {
    state.settings.autoPlayBestStream = state.autoPlayBestStream;
    state.settings.autoPlayNextEpisode = state.autoPlayNextEpisode;
    saveSettings();
  }

  function isDeadLink(url) {
    if (!state.settings.deadLinkDemotion) return false;
    var exp = state.deadLinkCache[url];
    if (!exp) return false;
    if (Date.now() > exp) {
      delete state.deadLinkCache[url];
      return false;
    }
    return true;
  }

  function markDeadLink(url) {
    if (!url) return;
    state.deadLinkCache[url] = Date.now() + DEAD_LINK_TTL_MS;
  }

  function isWatchlisted(id) {
    return state.watchlistIds.indexOf(id) !== -1;
  }

  function toggleWatchlist(id) {
    if (!id) return;
    var idx = state.watchlistIds.indexOf(id);
    if (idx === -1) {
      state.watchlistIds.push(id);
    } else {
      state.watchlistIds.splice(idx, 1);
    }
    try {
      localStorage.setItem("argus.tv.watchlist", JSON.stringify(state.watchlistIds));
    } catch (_) {}
  }

  function formatTime(sec) {
    var s = Math.max(0, Math.floor(Number(sec) || 0));
    var h = Math.floor(s / 3600);
    var m = Math.floor((s % 3600) / 60);
    var r = s % 60;
    var mm = m < 10 && h > 0 ? "0" + m : String(m);
    var rr = r < 10 ? "0" + r : String(r);
    return h > 0 ? (h + ":" + mm + ":" + rr) : (mm + ":" + rr);
  }

  function injectMacStyles() {
    if (document.getElementById("argus-mac-tv-styles")) return;
    var style = document.createElement("style");
    style.id = "argus-mac-tv-styles";
    style.textContent = [
      ":root { --argus-bg-canvas: #050507; --argus-bg-surface: #0D0E14; --argus-bg-elevated: #151722; --argus-bg-elevated-high: #1F2230; --argus-accent-brand: #7C6AEF; --argus-accent-white: #FFFFFF; --argus-border-subtle: rgba(255,255,255,0.08); --argus-focus-ring: #FFFFFF; }",
      "body { margin: 0; background: var(--argus-bg-canvas, #050507); color: var(--argus-text-primary, #F6F7FA); font-family: -apple-system, BlinkMacSystemFont, 'SF Pro Display', system-ui, sans-serif; overflow: hidden; }",
      "#argus-tv-root { padding: var(--argus-tv-safe-v, 27px) var(--argus-tv-safe-h, 48px); height: 100vh; box-sizing: border-box; overflow-y: auto; background: radial-gradient(circle at 18% -10%, rgba(124,106,239,0.16), transparent 52%), var(--argus-bg-canvas, #050507); }",
      ".tv-glass-bar { display: flex; justify-content: space-between; align-items: center; gap: 16px; padding: 12px 24px; margin-bottom: 24px; border-radius: 999px; background: rgba(13,14,20,0.9); border: 1px solid var(--argus-border-subtle, rgba(255,255,255,0.08)); }",
      ".tv-brand { font-size: 26px; font-weight: 800; color: var(--argus-accent-white, #FFFFFF); letter-spacing: 0.12em; }",
      ".tv-nav-pills { display: flex; gap: 8px; align-items: center; }",
      ".tv-nav-pill { display: inline-flex; align-items: center; gap: 8px; background: transparent; color: var(--argus-text-secondary, #B5B8C0); border: 1px solid transparent; border-radius: 999px; padding: 8px 18px; font-size: 15px; font-weight: 600; cursor: pointer; }",
      ".tv-nav-pill.is-active { background: var(--argus-accent-white, #FFFFFF); color: #050507; border-color: transparent; font-weight: 700; }",
      ".tv-nav-pill:focus { outline: none; border-color: var(--argus-focus-ring, #FFFFFF); transform: scale(1.04); }",
      ".tv-icon { width: 16px; height: 16px; display: inline-block; vertical-align: middle; flex-shrink: 0; }",
      ".tv-search-wrap { display: flex; gap: 10px; align-items: center; flex: 1; max-width: 440px; }",
      ".tv-search-input { flex: 1; background: var(--argus-bg-elevated, #151722); border: 1px solid var(--argus-border-subtle, rgba(255,255,255,0.08)); color: var(--argus-text-primary, #F6F7FA); border-radius: 999px; padding: 8px 16px; font-size: 16px; }",
      ".tv-search-input:focus { outline: none; border-color: var(--argus-focus-ring, #FFFFFF); }",
      ".tv-status { font-size: 16px; color: var(--argus-text-secondary, #B5B8C0); }",
      ".tv-hero { position: relative; height: var(--argus-tv-hero-height, 560px); border-radius: var(--argus-tv-glass-radius, 22px); overflow: hidden; margin-bottom: 36px; border: 1px solid var(--argus-border-subtle, rgba(255,255,255,0.08)); background: var(--argus-bg-surface, #16171B); }",
      ".tv-hero-bg { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }",
      ".tv-hero-scrim-v { position: absolute; inset: 0; background: linear-gradient(180deg, rgba(5,5,7,0.18) 0%, rgba(5,5,7,0.45) 50%, #050507 100%); }",
      ".tv-hero-scrim-h { position: absolute; inset: 0; background: linear-gradient(90deg, rgba(5,5,7,0.92) 0%, rgba(5,5,7,0.42) 55%, rgba(5,5,7,0) 100%); }",
      ".tv-hero-content { position: absolute; left: 40px; right: 40px; bottom: 36px; max-width: 760px; display: flex; flex-direction: column; gap: 14px; }",
      ".tv-pill-row { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; }",
      ".tv-badge-featured { background: var(--argus-accent-crimson, #F43F5E); color: #FFFFFF; font-size: 12px; font-weight: 800; letter-spacing: 0.08em; padding: 5px 12px; border-radius: 999px; }",
      ".tv-chip-glass { background: var(--argus-bg-elevated, #1F2128); color: var(--argus-text-primary, #F6F7FA); border: 1px solid var(--argus-border-subtle, rgba(255,255,255,0.08)); font-size: 13px; font-weight: 600; padding: 5px 12px; border-radius: 999px; }",
      ".tv-chip-rating { color: #F5C518; }",
      ".tv-hero-title { margin: 0; font-size: var(--argus-tv-hero-size, 48px); font-weight: 800; line-height: 1.08; }",
      ".tv-hero-desc { margin: 0; font-size: var(--argus-tv-body-size, 18px); color: var(--argus-text-secondary, #B5B8C0); line-height: 1.45; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }",
      ".tv-row { margin-bottom: 36px; }",
      ".tv-row h2 { font-size: var(--argus-tv-title-size, 28px); font-weight: 700; margin: 0 0 14px; }",
      ".tv-track { display: flex; gap: 28px; overflow-x: auto; padding: 12px 6px; }",
      ".tv-ranked-wrap { display: flex; align-items: flex-end; flex: 0 0 auto; }",
      ".tv-rank-num { font-size: 84px; font-weight: 900; line-height: 0.85; color: rgba(246,247,250,0.22); text-shadow: 0 4px 14px rgba(14,15,18,0.95); margin-right: -14px; margin-bottom: 24px; user-select: none; }",
      ".tv-card { position: relative; background: var(--argus-bg-surface, #16171B); border: 2px solid var(--argus-border-subtle, rgba(255,255,255,0.08)); border-radius: var(--argus-tv-card-radius, 16px); padding: 0; width: 220px; flex: 0 0 auto; color: inherit; text-align: left; cursor: pointer; transition: transform 140ms ease, border-color 140ms ease; overflow: hidden; }",
      ".tv-card-wide { width: 340px; }",
      ".tv-card:focus, .tv-card.is-focused { outline: none; border-color: var(--argus-focus-ring, #FFFFFF); border-width: 3px; transform: scale(var(--argus-tv-focus-scale, 1.06)); z-index: 2; }",
      ".tv-card img { width: 220px; height: 330px; object-fit: cover; display: block; background: var(--argus-bg-elevated, #1F2128); }",
      ".tv-card-wide img { width: 340px; height: 191px; }",
      ".tv-card-pct { position: absolute; bottom: 52px; left: 10px; background: var(--argus-bg-elevated, #1F2128); border: 1px solid var(--argus-border-subtle, rgba(255,255,255,0.08)); color: var(--argus-accent-white, #FFFFFF); font-size: 12px; font-weight: 700; padding: 3px 9px; border-radius: 999px; }",
      ".tv-card-progress { position: relative; width: 100%; height: 4px; background: rgba(255,255,255,0.18); }",
      ".tv-card-progress-bar { height: 100%; background: var(--argus-accent-crimson, #F43F5E); }",
      ".tv-card-rating { position: absolute; top: 10px; right: 10px; background: rgba(14,15,18,0.85); border: 1px solid var(--argus-border-subtle, rgba(255,255,255,0.08)); color: #F5C518; font-size: 12px; font-weight: 700; padding: 3px 8px; border-radius: 999px; }",
      ".tv-card-title { display: block; padding: 10px 12px; font-size: 18px; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }",
      ".tv-btn { display: inline-flex; align-items: center; gap: 8px; background: var(--argus-bg-elevated, #151722); color: var(--argus-text-primary, #F6F7FA); border: 2px solid var(--argus-border-subtle, rgba(255,255,255,0.08)); border-radius: 999px; padding: 12px 24px; font-size: 18px; font-weight: 600; cursor: pointer; }",
      ".tv-btn:focus { outline: none; border-color: var(--argus-focus-ring, #FFFFFF); transform: scale(1.04); }",
      ".tv-btn-primary { background: var(--argus-accent-white, #FFFFFF); color: #050507; border-color: transparent; font-weight: 700; }",
      ".tv-btn-primary:focus { background: var(--argus-accent-white, #FFFFFF); color: #050507; border-color: var(--argus-accent-brand, #7C6AEF); }",
      ".tv-btn-crimson { background: var(--argus-accent-crimson, #F43F5E); color: #FFFFFF; border-color: transparent; font-weight: 700; }",
      ".tv-btn-watchlisted { color: var(--argus-accent-white, #FFFFFF); border-color: var(--argus-accent-white, #FFFFFF); }",
      ".tv-empty-card { padding: 36px; border-radius: 18px; background: var(--argus-bg-glass-tint, rgba(18,22,34,0.88)); border: 1px solid var(--argus-border-glass, rgba(255,255,255,0.15)); color: var(--argus-text-secondary, #B5B8C0); font-size: 18px; }",
      ".tv-detail-hero { position: relative; min-height: 500px; border-radius: var(--argus-tv-glass-radius, 22px); overflow: hidden; border: 1px solid var(--argus-border-glass, rgba(255,255,255,0.15)); background: var(--argus-bg-surface, #0D0E14); margin-bottom: 24px; }",
      ".tv-detail-back { position: absolute; top: 24px; left: 28px; z-index: 3; }",
      ".tv-ep-list { display: flex; flex-direction: column; gap: 10px; margin-bottom: 36px; }",
      ".tv-ep-row { display: flex; align-items: center; gap: 16px; background: var(--argus-bg-surface, #0D0E14); border: 1px solid var(--argus-border-subtle, rgba(255,255,255,0.10)); border-radius: 14px; padding: 14px 18px; color: inherit; text-align: left; cursor: pointer; }",
      ".tv-ep-row:focus { outline: none; border-color: var(--argus-focus-ring, #FFFFFF); border-width: 2px; }",
      ".tv-ep-badge { background: rgba(124,106,239,0.18); color: var(--argus-accent-brand, #7C6AEF); font-weight: 700; font-size: 14px; padding: 6px 10px; border-radius: 8px; flex: 0 0 auto; }",
      ".tv-season-tabs { display: flex; gap: 10px; overflow-x: auto; padding: 4px 2px 14px; margin-bottom: 8px; }",
      ".tv-season-tab { background: var(--argus-bg-elevated, #151722); color: var(--argus-text-secondary, #B5B8C0); border: 1px solid var(--argus-border-subtle, rgba(255,255,255,0.12)); border-radius: 999px; padding: 8px 18px; font-size: 15px; font-weight: 600; cursor: pointer; flex: 0 0 auto; }",
      ".tv-season-tab.is-active { background: var(--argus-accent-white, #FFFFFF); color: #050507; border-color: transparent; font-weight: 700; }",
      ".tv-season-tab:focus { outline: none; border-color: var(--argus-focus-ring, #FFFFFF); border-width: 2px; transform: scale(1.04); }",
      ".tv-addons-panel { display: flex; flex-direction: column; gap: 20px; max-width: 920px; }",
      ".tv-panel-card { padding: 24px; border-radius: 18px; background: var(--argus-bg-surface, #0D0E14); border: 1px solid var(--argus-border-subtle, rgba(255,255,255,0.12)); display: flex; flex-direction: column; gap: 14px; }",
      ".tv-addon-row { display: flex; align-items: center; justify-content: space-between; gap: 16px; padding: 14px 18px; border-radius: 14px; background: rgba(255,255,255,0.04); border: 1px solid rgba(255,255,255,0.08); }",
      ".tv-addon-meta { display: flex; flex-direction: column; gap: 4px; min-width: 0; }",
      ".tv-addon-name { font-size: 18px; font-weight: 700; color: var(--argus-text-primary, #F6F7FA); }",
      ".tv-addon-sub { font-size: 14px; color: var(--argus-text-secondary, #B5B8C0); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }",
      ".tv-modal-backdrop { position: fixed; inset: 0; background: rgba(5,5,7,0.84); display: flex; align-items: center; justify-content: center; z-index: 9000; }",
      ".tv-modal-card { width: min(760px, 88vw); max-height: 78vh; overflow-y: auto; padding: 28px; border-radius: 22px; background: var(--argus-bg-surface, #0D0E14); border: 1px solid var(--argus-border-subtle, rgba(255,255,255,0.16)); display: flex; flex-direction: column; gap: 14px; }",
      ".tv-stream-row { display: flex; align-items: center; justify-content: space-between; gap: 14px; padding: 14px 18px; border-radius: 14px; background: rgba(255,255,255,0.05); border: 2px solid transparent; color: inherit; text-align: left; cursor: pointer; }",
      ".tv-stream-row:focus, .tv-stream-row.is-focused { outline: none; border-color: var(--argus-accent-brand, #7C6AEF); background: rgba(124,106,239,0.16); }",
      "#argus-tv-player { position: fixed; inset: 0; background: #000; z-index: 9999; display: none; flex-direction: column; justify-content: center; align-items: center; }",
      "#argus-tv-video { width: 100%; height: 100%; object-fit: contain; }",
      ".tv-player-hud { position: absolute; left: 48px; right: 48px; bottom: 36px; display: flex; flex-direction: column; gap: 12px; padding: 18px 24px; border-radius: 20px; background: rgba(13,14,20,0.92); border: 1px solid rgba(255,255,255,0.14); box-shadow: inset 0 1px 0 rgba(255,255,255,0.22); z-index: 10; }",
      ".tv-hud-top { display: flex; align-items: center; justify-content: space-between; gap: 16px; }",
      ".tv-hud-left { display: flex; align-items: center; gap: 14px; min-width: 0; }",
      ".tv-hud-title { font-size: 20px; font-weight: 700; color: var(--argus-text-primary, #F6F7FA); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }",
      ".tv-hud-time { font-size: 14px; font-weight: 600; color: var(--argus-accent-brand, #7C6AEF); flex: 0 0 auto; }",
      ".tv-hud-track { width: 100%; height: 6px; border-radius: 999px; background: rgba(255,255,255,0.18); overflow: hidden; }",
      ".tv-hud-fill { height: 100%; width: 0%; background: var(--argus-accent-brand, #7C6AEF); border-radius: 999px; }",
      ".tv-settings-tabs { display: flex; gap: 10px; flex-wrap: wrap; margin-bottom: 18px; }",
      ".tv-settings-tab { background: var(--argus-bg-elevated, #151722); color: var(--argus-text-secondary, #B5B8C0); border: 1px solid var(--argus-border-subtle, rgba(255,255,255,0.08)); border-radius: 10px; padding: 10px 20px; font-size: 16px; font-weight: 600; cursor: pointer; }",
      ".tv-settings-tab.is-active { background: var(--argus-accent-white, #FFFFFF); color: #050507; border-color: transparent; font-weight: 700; }",
      ".tv-settings-tab:focus { outline: none; border-color: var(--argus-focus-ring, #FFFFFF); transform: scale(1.04); }",
      ".tv-settings-card { padding: 20px 24px; border-radius: 16px; background: var(--argus-bg-surface, #16171B); border: 1px solid var(--argus-border-subtle, rgba(255,255,255,0.08)); display: flex; flex-direction: column; gap: 14px; }",
      ".tv-settings-row { display: flex; align-items: center; justify-content: space-between; gap: 18px; padding: 12px 0; border-bottom: 1px solid rgba(255,255,255,0.07); }",
      ".tv-settings-row:last-child { border-bottom: none; padding-bottom: 0; }",
      ".tv-settings-row-info { display: flex; flex-direction: column; gap: 3px; flex: 1; min-width: 0; }",
      ".tv-settings-row-title { font-size: 17px; font-weight: 600; color: var(--argus-text-primary, #F6F7FA); }",
      ".tv-settings-row-desc { font-size: 13px; color: var(--argus-text-secondary, #B5B8C0); }",
      ".tv-pill-toggle { background: var(--argus-bg-elevated, #1F2128); color: var(--argus-text-secondary, #B5B8C0); border: 1px solid var(--argus-border-subtle, rgba(255,255,255,0.08)); border-radius: 999px; padding: 8px 18px; font-size: 14px; font-weight: 700; cursor: pointer; flex: 0 0 auto; }",
      ".tv-pill-toggle.is-on { background: var(--argus-accent-crimson, #F43F5E); color: #FFFFFF; border-color: transparent; }",
      ".tv-pill-toggle:focus { outline: none; border-color: var(--argus-focus-ring, #FFFFFF); transform: scale(1.04); }",
      ".tv-input-dark { flex: 0 0 340px; background: var(--argus-bg-elevated, #1F2128); border: 1px solid var(--argus-border-subtle, rgba(255,255,255,0.08)); color: var(--argus-text-primary, #F6F7FA); border-radius: 10px; padding: 10px 14px; font-size: 15px; }",
      ".tv-input-dark:focus { outline: none; border-color: var(--argus-accent-white, #FFFFFF); }",
      ".tv-status-banner { padding: 14px 20px; border-radius: 14px; margin-bottom: 20px; background: rgba(244,63,94,0.14); border: 1px solid rgba(244,63,94,0.45); color: var(--argus-text-primary, #F6F7FA); font-size: 16px; font-weight: 600; }",
      ".tv-splash { position: fixed; inset: 0; background: #050507; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 16px; z-index: 9500; text-align: center; }",
      ".tv-splash-title { font-size: 52px; font-weight: 900; color: #FFFFFF; margin: 0; }",
      ".tv-splash-sub { font-size: 13px; letter-spacing: 0.25em; color: #B5B8C0; text-transform: uppercase; }",
      ".tv-splash-eye { font-size: 56px; color: #FFFFFF; animation: tvPulse 1.4s ease-in-out infinite; }",
      ".tv-splash-conn { font-size: 12px; letter-spacing: 0.35em; color: #B5B8C0; }",
      "@keyframes tvPulse { 0%, 100% { opacity: 0.65; transform: scale(0.95); } 50% { opacity: 1; transform: scale(1.06); } }",
      ".tv-picker-hero { padding: 22px; border-radius: 18px; background: #16171B; border: 1px solid rgba(255,255,255,0.08); display: flex; flex-direction: column; gap: 12px; }",
      ".tv-mode-pills { display: inline-flex; gap: 4px; padding: 4px; border-radius: 999px; background: #0D0E14; border: 1px solid rgba(255,255,255,0.08); }",
      ".tv-mode-pill { border: none; background: transparent; color: #B5B8C0; border-radius: 999px; padding: 6px 14px; font-size: 13px; font-weight: 600; cursor: pointer; }",
      ".tv-mode-pill.is-active { background: #7C6AEF; color: #FFFFFF; }"
    ].join("\n");
    document.head.appendChild(style);
  }

  function ensureSvgSprite() {
    if (document.getElementById("argus-svg-sprite")) return;
    var sprite = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    sprite.id = "argus-svg-sprite";
    sprite.setAttribute("style", "display:none");
    sprite.setAttribute("aria-hidden", "true");
    sprite.innerHTML = [
      "<symbol id='icon-home' viewBox='0 0 24 24' fill='none' stroke='currentColor' stroke-width='1.75' stroke-linecap='round' stroke-linejoin='round'><path d='M3 10l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z'/><polyline points='9 22 9 12 15 12 15 22'/></symbol>",
      "<symbol id='icon-compass' viewBox='0 0 24 24' fill='none' stroke='currentColor' stroke-width='1.75' stroke-linecap='round' stroke-linejoin='round'><circle cx='12' cy='12' r='10'/><polygon points='16.24 7.76 14.12 14.12 7.76 16.24 9.88 9.88 16.24 7.76'/></symbol>",
      "<symbol id='icon-search' viewBox='0 0 24 24' fill='none' stroke='currentColor' stroke-width='1.75' stroke-linecap='round' stroke-linejoin='round'><circle cx='11' cy='11' r='8'/><line x1='21' y1='21' x2='16.65' y2='16.65'/></symbol>",
      "<symbol id='icon-library' viewBox='0 0 24 24' fill='none' stroke='currentColor' stroke-width='1.75' stroke-linecap='round' stroke-linejoin='round'><path d='M4 19.5A2.5 2.5 0 0 1 6.5 17H20'/><path d='M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z'/></symbol>",
      "<symbol id='icon-play' viewBox='0 0 24 24' fill='none' stroke='currentColor' stroke-width='1.75' stroke-linecap='round' stroke-linejoin='round'><polygon points='5 3 19 12 5 21 5 3'/></symbol>",
      "<symbol id='icon-settings' viewBox='0 0 24 24' fill='none' stroke='currentColor' stroke-width='1.75' stroke-linecap='round' stroke-linejoin='round'><circle cx='12' cy='12' r='3'/><path d='M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z'/></symbol>"
    ].join("");
    document.body.appendChild(sprite);
  }

  function tvIcon(symbolId) {
    var svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("class", "tv-icon");
    svg.setAttribute("aria-hidden", "true");
    var use = document.createElementNS("http://www.w3.org/2000/svg", "use");
    use.setAttribute("href", "#" + symbolId);
    svg.appendChild(use);
    return svg;
  }

  function fetchCompanionPageSpec() {
    if (!state.companionUrl) return Promise.resolve(null);
    var base = state.companionUrl.replace(/\/+$/, "");
    return fetch(base + "/api/page-spec/home")
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (spec) {
        if (spec && Array.isArray(spec.sections)) {
          state.pageSpec = spec;
          render();
        }
        return spec;
      })
      .catch(function () { return null; });
  }

  function ensurePlayerHud() {
    var player = el("argus-tv-player");
    var video = el("argus-tv-video");
    if (!player || !video) return null;
    var hud = el("tv-player-hud");
    if (!hud) {
      hud = document.createElement("div");
      hud.id = "tv-player-hud";
      hud.className = "tv-player-hud";

      var top = document.createElement("div");
      top.className = "tv-hud-top";

      var left = document.createElement("div");
      left.className = "tv-hud-left";
      var backBtn = document.createElement("button");
      backBtn.className = "tv-btn";
      backBtn.dataset.action = "hud-back";
      backBtn.textContent = "← Back";

      var ppBtn = document.createElement("button");
      ppBtn.id = "tv-hud-playpause";
      ppBtn.className = "tv-btn tv-btn-primary";
      ppBtn.dataset.action = "hud-playpause";
      ppBtn.textContent = "❚❚ Pause";

      var titleSpan = document.createElement("span");
      titleSpan.id = "tv-hud-title";
      titleSpan.className = "tv-hud-title";
      titleSpan.textContent = state.playingTitle || "Now Playing";
      left.append(backBtn, ppBtn, titleSpan);

      var timeSpan = document.createElement("span");
      timeSpan.id = "tv-hud-time";
      timeSpan.className = "tv-hud-time";
      timeSpan.textContent = "0:00 / 0:00";
      top.append(left, timeSpan);

      var track = document.createElement("div");
      track.className = "tv-hud-track";
      var fill = document.createElement("div");
      fill.id = "tv-hud-progress-bar";
      fill.className = "tv-hud-fill";
      track.appendChild(fill);

      hud.append(top, track);
      player.appendChild(hud);

      video.addEventListener("timeupdate", updatePlayerHud);
      video.addEventListener("play", updatePlayerHud);
      video.addEventListener("pause", updatePlayerHud);
      video.addEventListener("ended", handleVideoEnded);
      video.addEventListener("error", handleVideoError);
    }
    return hud;
  }

  function updatePlayerHud() {
    var video = el("argus-tv-video");
    var titleEl = el("tv-hud-title");
    var ppEl = el("tv-hud-playpause");
    var timeEl = el("tv-hud-time");
    var fillEl = el("tv-hud-progress-bar");
    if (!video) return;
    if (titleEl) titleEl.textContent = state.playingTitle || "Now Playing";
    if (ppEl) ppEl.textContent = video.paused ? "▶ Play" : "❚❚ Pause";
    var cur = Number(video.currentTime) || 0;
    var dur = Number(video.duration) || 0;
    if (timeEl) timeEl.textContent = formatTime(cur) + " / " + formatTime(dur);
    if (fillEl) {
      var pct = dur > 0 ? Math.min(100, Math.max(0, (cur / dur) * 100)) : 0;
      fillEl.style.width = pct.toFixed(1) + "%";
    }
  }

  function classifyStreamItem(raw, addonName) {
    if (!raw) return null;
    var url = raw.url ? String(raw.url).trim() : "";
    var infoHash = raw.infoHash ? String(raw.infoHash).trim() : "";
    if (!url && (!infoHash || !state.companionUrl)) return null;
    if (url && isDeadLink(url)) return null;
    var label = String(raw.title || raw.name || raw.description || addonName || "Stream").replace(/\s+/g, " ").trim();
    var lower = (label + " " + url).toLowerCase();
    if (state.settings.hideZeroSeederStreams && (lower.indexOf("👤 0") !== -1 || lower.indexOf("0 seeders") !== -1)) {
      return null;
    }
    var quality = 150;
    if (lower.indexOf("2160p") !== -1 || lower.indexOf("4k") !== -1 || lower.indexOf("uhd") !== -1) quality = 400;
    else if (lower.indexOf("1080p") !== -1 || lower.indexOf("fhd") !== -1) quality = 300;
    else if (lower.indexOf("720p") !== -1 || lower.indexOf("hd") !== -1) quality = 200;
    else if (lower.indexOf("480p") !== -1 || lower.indexOf("sd") !== -1) quality = 100;

    if (state.settings.dataSaverMode === "budget") {
      if (quality >= 400) quality -= 250;
      else if (quality === 300) quality -= 100;
      else quality += 40;
    } else if (state.settings.dataSaverMode === "balanced" && quality >= 400) {
      quality -= 120;
    }

    if (lower.indexOf("hevc") !== -1 || lower.indexOf("x265") !== -1 || lower.indexOf("hdr") !== -1 || lower.indexOf("dv") !== -1) quality += 25;
    if (lower.indexOf(".mp4") !== -1 || lower.indexOf(".m3u8") !== -1) quality += 30;

    var groups = String(state.settings.preferredReleaseGroups || "").split(",").map(function (g) { return g.trim().toLowerCase(); }).filter(Boolean);
    groups.forEach(function (g) { if (lower.indexOf(g) !== -1) quality += 60; });
    var hosts = String(state.settings.preferredHosts || "").split(",").map(function (h) { return h.trim().toLowerCase(); }).filter(Boolean);
    hosts.forEach(function (h) { if (lower.indexOf(h) !== -1) quality += 60; });

    var bingeGroup = raw.behaviorHints && raw.behaviorHints.bingeGroup ? String(raw.behaviorHints.bingeGroup) : null;
    return {
      url: url,
      infoHash: infoHash || null,
      fileIdx: raw.fileIdx !== undefined ? raw.fileIdx : null,
      sources: Array.isArray(raw.sources) ? raw.sources : [],
      needsCompanionResolve: !url && Boolean(infoHash),
      label: label,
      addonName: addonName || "Addon",
      qualityScore: quality,
      ttfbMs: null,
      bingeGroup: bingeGroup,
      finalScore: quality
    };
  }

  function probeStreamUrl(url) {
    return new Promise(function (resolve) {
      var ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
      var timer = setTimeout(function () {
        if (ctrl) ctrl.abort();
        resolve({ ok: false, dead: false, ttfbMs: 4000 });
      }, 4000);
      var t0 = Date.now();
      fetch(url, { method: "HEAD", signal: ctrl ? ctrl.signal : undefined })
        .then(function (res) {
          if (res.status === 405 && ctrl) {
            return fetch(url, { method: "GET", headers: { Range: "bytes=0-65535" }, signal: ctrl.signal });
          }
          return res;
        })
        .then(function (res) {
          clearTimeout(timer);
          var ct = (res.headers && res.headers.get("content-type") || "").toLowerCase();
          if (!res.ok || ct.indexOf("text/html") === 0) {
            markDeadLink(url);
            resolve({ ok: false, dead: true, ttfbMs: Date.now() - t0 });
            return;
          }
          resolve({ ok: true, dead: false, ttfbMs: Date.now() - t0 });
        })
        .catch(function () {
          clearTimeout(timer);
          // CORS or network hiccup on Smart TV browser: keep neutral unless playback fails
          resolve({ ok: false, dead: false, ttfbMs: null });
        });
    });
  }

  function resolveBestAndRankedStreams(mediaType, mediaId, preferredBingeGroup) {
    var bases = state.addonUrls.slice();
    var kind = mediaType === "series" ? "series" : "movie";
    var encId = encodeURIComponent(mediaId);
    return Promise.all(bases.map(function (rawBase) {
      var base = normalizeAddonBase(rawBase);
      var manifest = state.addonManifests[base];
      var addonName = (manifest && manifest.name) ? manifest.name : base;
      return fetch(base + "/stream/" + kind + "/" + encId + ".json")
        .then(function (r) { return r.json(); })
        .then(function (d) {
          var list = (d && Array.isArray(d.streams)) ? d.streams : [];
          return list.map(function (s) { return classifyStreamItem(s, addonName); }).filter(Boolean);
        })
        .catch(function () { return []; });
    })).then(function (groups) {
      var direct = [];
      var hashCands = [];
      var seen = {};
      groups.forEach(function (g) {
        g.forEach(function (item) {
          var key = item.url || ("hash:" + item.infoHash + ":" + String(item.fileIdx || 0));
          if (!seen[key]) {
            seen[key] = true;
            if (item.needsCompanionResolve) hashCands.push(item);
            else direct.push(item);
          }
        });
      });

      var resolveHashes = (state.companionUrl && hashCands.length > 0)
        ? Promise.all(hashCands.slice(0, 5).map(function (cand) {
            var base = state.companionUrl.replace(/\/+$/, "");
            return fetch(base + "/api/stream/resolve", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                infoHash: cand.infoHash,
                fileIdx: cand.fileIdx,
                sources: cand.sources,
                rdKey: state.settings.rdKey || "",
                tbKey: state.settings.tbKey || "",
                adKey: state.settings.adKey || "",
                pmKey: state.settings.pmKey || ""
              })
            })
              .then(function (r) { return r.ok ? r.json() : null; })
              .then(function (d) {
                if (d && d.url) {
                  cand.url = String(d.url).trim();
                  cand.needsCompanionResolve = false;
                  return cand;
                }
                return null;
              })
              .catch(function () { return null; });
          })).then(function (resolved) { return resolved.filter(Boolean); })
        : Promise.resolve([]);

      return resolveHashes.then(function (resolvedHashes) {
        var all = direct.concat(resolvedHashes);
        all.sort(function (a, b) { return b.qualityScore - a.qualityScore; });
        if (!state.settings.bestLinkScoring) return all;
        var top = all.slice(0, 5);
        var rest = all.slice(5);
        return Promise.all(top.map(function (cand) {
          return probeStreamUrl(cand.url).then(function (probe) {
            if (probe.dead) return null;
            cand.ttfbMs = probe.ttfbMs;
            var speedBonus = probe.ok && probe.ttfbMs !== null ? Math.max(0, 120 - Math.floor(probe.ttfbMs / 15)) : 0;
            var bingeBonus = (state.settings.keepSourceNextEpisode && preferredBingeGroup && cand.bingeGroup === preferredBingeGroup) ? 80 : 0;
            cand.finalScore = cand.qualityScore + speedBonus + bingeBonus;
            return cand;
          });
        })).then(function (probed) {
          var ranked = probed.filter(Boolean).concat(rest);
          ranked.sort(function (a, b) { return b.finalScore - a.finalScore; });
          return ranked;
        });
      });
    });
  }

  function loadAddonManifestsAndCatalogs() {
    var bases = state.addonUrls.map(normalizeAddonBase).filter(Boolean);
    return Promise.all(bases.map(function (base) {
      return fetch(base + "/manifest.json")
        .then(function (r) { return r.json(); })
        .then(function (manifest) {
          if (manifest) state.addonManifests[base] = manifest;
          return { base: base, manifest: manifest };
        })
        .catch(function () { return { base: base, manifest: null }; });
    })).then(function (entries) {
      var catalogFetches = [];
      entries.forEach(function (entry) {
        var m = entry.manifest;
        if (!m || !Array.isArray(m.catalogs)) return;
        if (entry.base.indexOf("v3-cinemeta.strem.io") !== -1) return;
        var cat = m.catalogs.find(function (c) {
          return !Array.isArray(c.extra) || !c.extra.some(function (e) { return e.isRequired; });
        });
        if (!cat) return;
        catalogFetches.push(
          fetch(entry.base + "/catalog/" + encodeURIComponent(cat.type) + "/" + encodeURIComponent(cat.id) + ".json")
            .then(function (r) { return r.json(); })
            .then(function (d) {
              var metas = (d && Array.isArray(d.metas)) ? d.metas.slice(0, 16) : [];
              if (metas.length === 0) return null;
              return { title: (m.name || "Addon") + " · " + (cat.name || cat.id), items: metas, ranked: false };
            })
            .catch(function () { return null; })
        );
      });
      return Promise.all(catalogFetches).then(function (rows) {
        state.addonCatalogRows = rows.filter(Boolean);
        render();
      });
    });
  }

  function playMedia(item, meta, epId, forcePicker) {
    if (!item) return;
    state.isResolvingStreams = true;
    state.statusMessage = "Finding best stream...";
    render();

    var preferredBinge = state.activePlayback ? state.activePlayback.bingeGroup : null;
    var titleBase = (meta && (meta.name || meta.title)) || item.name || item.title || item.id;
    var displayTitle = epId ? (titleBase + " · " + epId.split(":").slice(1).join("x")) : titleBase;

    resolveBestAndRankedStreams(item.type, epId || item.id, preferredBinge).then(function (streams) {
      state.isResolvingStreams = false;
      state.statusMessage = "";
      if (streams.length === 0 && item.streamUrl) {
        streams = [{ url: item.streamUrl, label: "Direct Stream", addonName: "Catalog", qualityScore: 150, ttfbMs: null, bingeGroup: null, finalScore: 150 }];
      }
      if (streams.length === 0) {
        state.statusMessage = "No playable streams found from installed addons.";
        render();
        return;
      }

      if (!forcePicker && state.autoPlayBestStream) {
        state.activePlayback = {
          item: item,
          meta: meta || item,
          epId: epId || null,
          streams: streams,
          currentIndex: 0,
          bingeGroup: streams[0].bingeGroup,
          mediaKey: epId || item.id
        };
        playStream(streams[0].url, displayTitle);
      } else {
        state.activePlayback = {
          item: item,
          meta: meta || item,
          epId: epId || null,
          streams: streams,
          currentIndex: 0,
          bingeGroup: streams[0].bingeGroup,
          mediaKey: epId || item.id
        };
        state.streamPicker = {
          title: displayTitle,
          streams: streams,
          selectedIndex: 0
        };
        render();
      }
    });
  }

  function handleVideoError() {
    var pb = state.activePlayback;
    if (!pb || !Array.isArray(pb.streams)) return;
    var failed = pb.streams[pb.currentIndex];
    if (failed) markDeadLink(failed.url);
    if (state.settings.streamMirrorFailover && pb.currentIndex + 1 < pb.streams.length) {
      pb.currentIndex += 1;
      var next = pb.streams[pb.currentIndex];
      pb.bingeGroup = next.bingeGroup;
      state.statusMessage = "Failover to mirror " + (pb.currentIndex + 1) + "/" + pb.streams.length;
      playStream(next.url, state.playingTitle);
    } else {
      state.statusMessage = "All stream mirrors failed.";
      closePlayer();
      render();
    }
  }

  function handleVideoEnded() {
    var pb = state.activePlayback;
    if (!state.autoPlayNextEpisode || !pb || !pb.epId) return;
    var meta = pb.meta || {};
    var videos = Array.isArray(meta.videos) ? meta.videos : [];
    if (videos.length === 0) return;

    var parts = pb.epId.split(":");
    var curSeason = Number(parts[parts.length - 2] || 1);
    var curEp = Number(parts[parts.length - 1] || 1);
    var sorted = videos.slice().sort(function (a, b) {
      var sa = Number(a.season != null ? a.season : 1);
      var sb = Number(b.season != null ? b.season : 1);
      if (sa !== sb) return sa - sb;
      return Number(a.episode || 0) - Number(b.episode || 0);
    });
    var idx = -1;
    for (var i = 0; i < sorted.length; i++) {
      if (Number(sorted[i].season != null ? sorted[i].season : 1) === curSeason && Number(sorted[i].episode || 0) === curEp) {
        idx = i;
        break;
      }
    }
    if (idx !== -1 && idx + 1 < sorted.length) {
      var nextEp = sorted[idx + 1];
      var nextEpId = pb.item.id + ":" + (nextEp.season != null ? nextEp.season : 1) + ":" + (nextEp.episode || 1);
      playMedia(pb.item, meta, nextEpId, false);
    }
  }

  function makeChip(text, isRating) {
    var span = document.createElement("span");
    span.className = "tv-chip-glass" + (isRating ? " tv-chip-rating" : "");
    span.textContent = text;
    return span;
  }

  function extractAmbientColor(url, cb) {
    if (!url) return;
    var img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = function () {
      try {
        var c = document.createElement("canvas");
        c.width = 4; c.height = 4;
        var ctx = c.getContext("2d");
        ctx.drawImage(img, 0, 0, 4, 4);
        var p = ctx.getImageData(1, 1, 1, 1).data;
        cb("rgba(" + p[0] + "," + p[1] + "," + p[2] + ",0.28)");
      } catch (_) {
        cb("rgba(234,176,107,0.18)");
      }
    };
    img.onerror = function () { cb("rgba(234,176,107,0.16)"); };
    img.src = url;
  }

  function openDetail(item) {
    state.activeItem = item;
    state.activeDetail = null;
    state.selectedSeason = null;
    state.ambientColor = null;
    state.statusMessage = "";
    extractAmbientColor(item.background || item.poster, function (col) {
      if (state.activeItem && state.activeItem.id === item.id) {
        state.ambientColor = col;
        var root = el("argus-tv-root");
        if (root) root.style.background = "radial-gradient(circle at 20% 0%, " + col + ", transparent 60%)";
      }
    });
    render();
    var kind = item.type === "series" ? "series" : "movie";
    fetch("https://v3-cinemeta.strem.io/meta/" + kind + "/" + encodeURIComponent(item.id) + ".json")
      .then(function (r) { return r.json(); })
      .then(function (d) {
        if (state.activeItem && state.activeItem.id === item.id && d && d.meta) {
          state.activeDetail = d.meta;
          render();
        }
      })
      .catch(function () {});
  }

  function runSearch(q) {
    var query = (q || "").trim();
    state.searchQuery = query;
    if (!query) {
      state.searchResults = [];
      render();
      return;
    }
    var enc = encodeURIComponent(query);
    var fetches = [
      fetch("https://v3-cinemeta.strem.io/catalog/movie/top/search=" + enc + ".json").then(function (r) { return r.json(); }).catch(function () { return { metas: [] }; }),
      fetch("https://v3-cinemeta.strem.io/catalog/series/top/search=" + enc + ".json").then(function (r) { return r.json(); }).catch(function () { return { metas: [] }; })
    ];
    state.addonUrls.forEach(function (rawBase) {
      var base = normalizeAddonBase(rawBase);
      if (base.indexOf("v3-cinemeta.strem.io") !== -1) return;
      var m = state.addonManifests[base];
      if (!m || !Array.isArray(m.catalogs)) return;
      m.catalogs.slice(0, 2).forEach(function (cat) {
        fetches.push(
          fetch(base + "/catalog/" + encodeURIComponent(cat.type) + "/" + encodeURIComponent(cat.id) + "/search=" + enc + ".json")
            .then(function (r) { return r.json(); })
            .catch(function () { return { metas: [] }; })
        );
      });
    });
    Promise.all(fetches).then(function (res) {
      var merged = [];
      var seen = {};
      res.forEach(function (r) {
        (r.metas || []).slice(0, 10).forEach(function (it) {
          if (it && it.id && !seen[it.id]) {
            seen[it.id] = true;
            merged.push(it);
          }
        });
      });
      state.searchResults = merged;
      state.focusedRow = 0;
      state.focusedCol = 0;
      render();
    });
  }

  function getVisibleRows() {
    var catalog = state.movies.concat(state.series);
    if (state.activeTab === "watchlist") {
      var saved = catalog.filter(function (it) { return isWatchlisted(it.id); });
      return saved.length > 0 ? [{ title: "Watchlist", items: saved, ranked: false }] : [];
    }
    if (state.activeTab === "addons") {
      return [];
    }
    var rows = [];
    var seenTitles = {};
    if (state.searchResults.length > 0) {
      rows.push({ title: 'Search: "' + state.searchQuery + '"', items: state.searchResults, ranked: false });
    }
    if (state.pageSpec && Array.isArray(state.pageSpec.sections)) {
      state.pageSpec.sections.forEach(function (sec) {
        if (sec && (sec.kind === "rail" || sec.kind === "grid") && Array.isArray(sec.items) && sec.items.length > 0 && sec.title) {
          seenTitles[sec.title] = true;
          rows.push({ title: sec.title, items: sec.items, ranked: Boolean(sec.ranked), wide: Boolean(sec.wide) });
        }
      });
    }
    var cw = catalog.filter(function (it) {
      var p = state.progressById[it.id];
      return p && p > 0.01 && p < 0.92;
    });
    if (cw.length > 0 && !seenTitles["Continue Watching"]) {
      rows.push({ title: "Continue Watching", items: cw, ranked: false, wide: true });
    }
    if (!seenTitles["Top 10 Movies"]) rows.push({ title: "Top 10 Movies", items: state.movies.slice(0, 10), ranked: true });
    if (!seenTitles["Top 10 Series"]) rows.push({ title: "Top 10 Series", items: state.series.slice(0, 10), ranked: true });
    state.addonCatalogRows.forEach(function (row) {
      if (!seenTitles[row.title]) rows.push(row);
    });
    return rows;
  }

  function renderStreamPickerModal(root) {
    if (!state.streamPicker) return;
    var backdrop = document.createElement("div");
    backdrop.className = "tv-modal-backdrop";

    var card = document.createElement("div");
    card.className = "tv-modal-card";
    card.style.background = "#050507";

    var headerRow = document.createElement("div");
    headerRow.style.display = "flex";
    headerRow.style.justifyContent = "space-between";
    headerRow.style.alignItems = "center";
    headerRow.style.gap = "12px";

    var h2 = document.createElement("h2");
    h2.style.margin = "0";
    h2.textContent = state.streamPicker.title;

    var closeBtn = document.createElement("button");
    closeBtn.className = "tv-btn";
    closeBtn.dataset.action = "close-picker";
    closeBtn.textContent = "← Back";
    headerRow.append(closeBtn, h2);
    card.appendChild(headerRow);

    var best = state.streamPicker.streams[0];
    if (best) {
      var hero = document.createElement("div");
      hero.className = "tv-picker-hero";
      var bTitle = document.createElement("div");
      bTitle.className = "tv-addon-name";
      bTitle.textContent = best.label;
      var bSub = document.createElement("div");
      bSub.className = "tv-addon-sub";
      bSub.textContent = best.addonName + (best.ttfbMs !== null ? (" · " + best.ttfbMs + "ms") : "");
      var playRow = document.createElement("div");
      playRow.style.display = "flex";
      playRow.style.alignItems = "center";
      playRow.style.gap = "12px";
      var playHeroBtn = document.createElement("button");
      playHeroBtn.className = "tv-btn tv-btn-primary";
      playHeroBtn.dataset.action = "pick-stream";
      playHeroBtn.dataset.streamIndex = "0";
      playHeroBtn.textContent = "▶ Play";
      var via = document.createElement("span");
      via.className = "tv-addon-sub";
      via.textContent = "VIA " + String(best.addonName || "ADDON").toUpperCase();
      playRow.append(playHeroBtn, via);
      hero.append(bTitle, bSub, playRow);
      card.appendChild(hero);
    }

    state.streamPicker.streams.forEach(function (s, idx) {
      var rowBtn = document.createElement("button");
      rowBtn.className = "tv-stream-row" + (idx === state.streamPicker.selectedIndex ? " is-focused" : "");
      rowBtn.dataset.action = "pick-stream";
      rowBtn.dataset.streamIndex = String(idx);

      var left = document.createElement("div");
      left.className = "tv-addon-meta";
      var name = document.createElement("span");
      name.className = "tv-addon-name";
      name.textContent = s.label;
      var sub = document.createElement("span");
      sub.className = "tv-addon-sub";
      sub.textContent = s.addonName + (s.ttfbMs !== null ? (" · " + s.ttfbMs + "ms") : "");
      left.append(name, sub);

      var badge = document.createElement("span");
      badge.className = "tv-ep-badge";
      badge.textContent = "Score " + s.finalScore;

      rowBtn.append(left, badge);
      card.appendChild(rowBtn);
    });

    backdrop.appendChild(card);
    root.appendChild(backdrop);

    var firstStream = card.querySelector('.tv-stream-row[data-stream-index="' + state.streamPicker.selectedIndex + '"]');
    if (firstStream) firstStream.focus();
  }

  function renderAddonsTab(root) {
    var wrap = document.createElement("div");
    wrap.className = "tv-addons-panel";

    var prefsCard = document.createElement("div");
    prefsCard.className = "tv-panel-card";
    var pTitle = document.createElement("h2");
    pTitle.style.margin = "0";
    pTitle.textContent = "Playback & Autoplay";

    var pRow = document.createElement("div");
    pRow.className = "tv-pill-row";

    var bestBtn = document.createElement("button");
    bestBtn.className = "tv-btn" + (state.autoPlayBestStream ? " tv-btn-watchlisted" : "");
    bestBtn.dataset.action = "toggle-auto-best";
    bestBtn.textContent = "Autoplay Best Stream: " + (state.autoPlayBestStream ? "ON" : "OFF");

    var nextBtn = document.createElement("button");
    nextBtn.className = "tv-btn" + (state.autoPlayNextEpisode ? " tv-btn-watchlisted" : "");
    nextBtn.dataset.action = "toggle-auto-next";
    nextBtn.textContent = "Autoplay Next Episode: " + (state.autoPlayNextEpisode ? "ON" : "OFF");

    pRow.append(bestBtn, nextBtn);
    prefsCard.append(pTitle, pRow);
    wrap.appendChild(prefsCard);

    var addCard = document.createElement("div");
    addCard.className = "tv-panel-card";
    var aTitle = document.createElement("h2");
    aTitle.style.margin = "0";
    aTitle.textContent = "Install Stremio Addon";

    var addRow = document.createElement("div");
    addRow.style.display = "flex";
    addRow.style.gap = "12px";
    var addInput = document.createElement("input");
    addInput.id = "tv-addon-input";
    addInput.className = "tv-search-input";
    addInput.placeholder = "https://addon-host/manifest.json";
    var addBtn = document.createElement("button");
    addBtn.className = "tv-btn tv-btn-primary";
    addBtn.dataset.action = "install-addon";
    addBtn.textContent = "+ Install";
    addRow.append(addInput, addBtn);
    addCard.append(aTitle, addRow);

    state.addonUrls.forEach(function (rawBase) {
      var base = normalizeAddonBase(rawBase);
      var m = state.addonManifests[base];
      var row = document.createElement("div");
      row.className = "tv-addon-row";
      var meta = document.createElement("div");
      meta.className = "tv-addon-meta";
      var name = document.createElement("span");
      name.className = "tv-addon-name";
      name.textContent = m && m.name ? (m.name + (m.version ? " v" + m.version : "")) : base;
      var sub = document.createElement("span");
      sub.className = "tv-addon-sub";
      sub.textContent = (m && m.description) ? m.description : base;
      meta.append(name, sub);

      var rmBtn = document.createElement("button");
      rmBtn.className = "tv-btn";
      rmBtn.dataset.action = "remove-addon";
      rmBtn.dataset.addonUrl = base;
      rmBtn.textContent = "Remove";
      row.append(meta, rmBtn);
      addCard.appendChild(row);
    });

    wrap.appendChild(addCard);
    root.appendChild(wrap);
  }

  function renderSettingsTab(root) {
    var wrap = document.createElement("div");
    wrap.className = "tv-addons-panel";

    var categories = [
      { id: "playback", label: "Playback" },
      { id: "streams", label: "Streams & Debrid" },
      { id: "subtitles", label: "Subtitles & Audio" },
      { id: "appearance", label: "Appearance & Network" }
    ];

    var tabBar = document.createElement("div");
    tabBar.className = "tv-settings-tabs";
    categories.forEach(function (cat) {
      var btn = document.createElement("button");
      btn.className = "tv-settings-tab" + (state.activeSettingsCategory === cat.id ? " is-active" : "");
      btn.dataset.action = "switch-settings-cat";
      btn.dataset.cat = cat.id;
      btn.textContent = cat.label;
      tabBar.appendChild(btn);
    });
    wrap.appendChild(tabBar);

    function createCard(title) {
      var card = document.createElement("div");
      card.className = "tv-settings-card";
      var h = document.createElement("h2");
      h.style.margin = "0 0 4px";
      h.style.fontSize = "20px";
      h.textContent = title;
      card.appendChild(h);
      return card;
    }

    function addToggleRow(card, key, title, desc) {
      var row = document.createElement("div");
      row.className = "tv-settings-row";
      var info = document.createElement("div");
      info.className = "tv-settings-row-info";
      var t = document.createElement("span"); t.className = "tv-settings-row-title"; t.textContent = title;
      var d = document.createElement("span"); d.className = "tv-settings-row-desc"; d.textContent = desc;
      info.append(t, d);

      var on = Boolean(state.settings[key]);
      var btn = document.createElement("button");
      btn.className = "tv-pill-toggle" + (on ? " is-on" : "");
      btn.dataset.action = "toggle-setting";
      btn.dataset.settingKey = key;
      btn.textContent = on ? "ON" : "OFF";
      row.append(info, btn);
      card.appendChild(row);
    }

    function addCycleRow(card, key, title, desc, options) {
      var row = document.createElement("div");
      row.className = "tv-settings-row";
      var info = document.createElement("div");
      info.className = "tv-settings-row-info";
      var t = document.createElement("span"); t.className = "tv-settings-row-title"; t.textContent = title;
      var d = document.createElement("span"); d.className = "tv-settings-row-desc"; d.textContent = desc;
      info.append(t, d);

      var btn = document.createElement("button");
      btn.className = "tv-pill-toggle is-on";
      btn.dataset.action = "cycle-setting";
      btn.dataset.settingKey = key;
      btn.dataset.options = JSON.stringify(options);
      btn.textContent = String(state.settings[key]);
      row.append(info, btn);
      card.appendChild(row);
    }

    function addInputRow(card, key, title, desc, placeholder, isSecret) {
      var row = document.createElement("div");
      row.className = "tv-settings-row";
      var info = document.createElement("div");
      info.className = "tv-settings-row-info";
      var t = document.createElement("span"); t.className = "tv-settings-row-title"; t.textContent = title;
      var d = document.createElement("span"); d.className = "tv-settings-row-desc"; d.textContent = desc;
      info.append(t, d);

      var inp = document.createElement("input");
      inp.className = "tv-input-dark";
      inp.type = isSecret ? "password" : "text";
      inp.placeholder = placeholder || "";
      inp.value = key === "__companionUrl" ? String(state.companionUrl || "") : String(state.settings[key] || "");
      inp.addEventListener("change", function () {
        if (key === "__companionUrl") {
          state.companionUrl = inp.value.trim();
          try { localStorage.setItem("argus.tv.companionUrl", state.companionUrl); } catch (_) {}
        } else {
          state.settings[key] = inp.value.trim();
          saveSettings();
        }
      });
      row.append(info, inp);
      card.appendChild(row);
    }

    if (state.activeSettingsCategory === "playback") {
      var pbCard = createCard("Playback & Autoplay");
      addToggleRow(pbCard, "autoPlayBestStream", "Auto-Play Best Stream", "Automatically start the top-ranked stream without prompting");
      addToggleRow(pbCard, "autoPlayNextEpisode", "Auto-Play Next Episode", "Advance seamlessly to the next episode when playback ends");
      addToggleRow(pbCard, "keepSourceNextEpisode", "Keep Source on Binge", "Prefer the same release group or host for consecutive episodes");
      addToggleRow(pbCard, "resumePlayback", "Resume Playback", "Remember your last position across movies and episodes");
      addToggleRow(pbCard, "resumeMicroRewind", "5s Micro-Rewind on Resume", "Rewind 5 seconds when resuming so you never miss dialogue");
      addCycleRow(pbCard, "defaultPlaybackSpeed", "Default Speed", "Initial playback rate for new videos", [0.75, 1.0, 1.25, 1.5, 2.0]);
      addCycleRow(pbCard, "seekBackStepSec", "Seek Backward (sec)", "Jump duration for left arrow key", [5, 10, 15, 30]);
      addCycleRow(pbCard, "seekForwardStepSec", "Seek Forward (sec)", "Jump duration for right arrow key", [5, 10, 15, 30]);
      wrap.appendChild(pbCard);
    } else if (state.activeSettingsCategory === "streams") {
      var stCard = createCard("Streams, Addons & Debrid");
      addToggleRow(stCard, "bestLinkScoring", "Best-Link Scoring", "Probe top streams for TTFB latency and rank by quality + speed");
      addToggleRow(stCard, "deadLinkDemotion", "Dead-Link Demotion", "Temporarily hide streams that return HTTP errors or HTML");
      addToggleRow(stCard, "streamMirrorFailover", "Automatic Mirror Failover", "Switch to the next ranked mirror if playback fails");
      addToggleRow(stCard, "hideZeroSeederStreams", "Hide 0-Seeder Streams", "Filter out uncached streams with zero active seeders");
      addToggleRow(stCard, "debridFailover", "Debrid Failover", "Try secondary Debrid providers when primary resolution fails");
      addCycleRow(stCard, "streamFilterLevel", "Stream Filter Level", "Strictness when filtering low-quality or mismatched streams", ["strict", "balanced", "off"]);
      addCycleRow(stCard, "addonTimeoutSec", "Addon Timeout (sec)", "Maximum wait time per Stremio addon request", [10, 20, 30, 45]);
      addInputRow(stCard, "preferredReleaseGroups", "Preferred Release Groups", "Comma-separated groups boosted in ranking", "e.g. FraMeSToR, NTb");
      addInputRow(stCard, "preferredHosts", "Preferred Hosts", "Comma-separated host keywords boosted in ranking", "e.g. host1, host2");
      addInputRow(stCard, "rdKey", "Real-Debrid API Key", "Passed to paired Mac companion for stream resolution", "Paste token", true);
      addInputRow(stCard, "tbKey", "TorBox API Key", "Passed to paired Mac companion for stream resolution", "Paste token", true);
      addInputRow(stCard, "adKey", "AllDebrid API Key", "Passed to paired Mac companion for stream resolution", "Paste token", true);
      addInputRow(stCard, "pmKey", "Premiumize API Key", "Passed to paired Mac companion for stream resolution", "Paste token", true);
      wrap.appendChild(stCard);
    } else if (state.activeSettingsCategory === "subtitles") {
      var saCard = createCard("Subtitles & Audio");
      addToggleRow(saCard, "subtitlesOffByDefault", "Subtitles Off by Default", "Start playback without subtitles unless enabled manually");
      addToggleRow(saCard, "audioNormalize", "Normalize Audio", "Keep dialogue and action volume balanced");
      addToggleRow(saCard, "audioNightMode", "Night Mode", "Reduce dynamic range for late-night viewing");
      addCycleRow(saCard, "subFontSize", "Subtitle Font Size", "On-screen subtitle text size", [24, 32, 40, 48]);
      addInputRow(saCard, "preferredSubLangs", "Preferred Subtitle Languages", "Comma-separated language preferences", "English");
      addInputRow(saCard, "preferredAudioLangs", "Preferred Audio Languages", "Comma-separated audio track preferences", "English,Japanese");
      wrap.appendChild(saCard);
    } else {
      var apCard = createCard("Appearance, Privacy & Companion");
      addInputRow(apCard, "__companionUrl", "Mac Companion Server URL", "Required for infoHash resolution and progress sync", "LAN Host URL");
      addToggleRow(apCard, "hideSpoilers", "Hide Episode Spoilers", "Conceal episode descriptions until watched");
      addToggleRow(apCard, "hideWatchedInCatalogs", "Hide Watched Titles", "Omit completed titles from home shelves");
      addToggleRow(apCard, "showImdbBadge", "Show IMDb Rating Badges", "Display star ratings on poster cards");
      addToggleRow(apCard, "showQualityBadge", "Show Quality Badges", "Display 4K/HDR/Atmos pills on stream rows");
      addToggleRow(apCard, "reduceMotion", "Reduce Motion", "Minimize focus scale and transition animations");
      addToggleRow(apCard, "blockTrackers", "Block Trackers", "Strip tracking parameters from external stream URLs");
      addCycleRow(apCard, "dataSaverMode", "Data Saver Mode", "Prefer lower-bitrate streams on metered connections", ["off", "budget", "balanced", "high"]);
      addInputRow(apCard, "region", "Catalog Region", "ISO country code for regional metadata", "US");
      wrap.appendChild(apCard);

      var resetBtn = document.createElement("button");
      resetBtn.className = "tv-btn";
      resetBtn.dataset.action = "reset-settings";
      resetBtn.textContent = "Reset All Settings to Defaults";
      wrap.appendChild(resetBtn);
    }

    root.appendChild(wrap);
  }

  function render() {
    injectMacStyles();
    var root = el("argus-tv-root");
    if (!root) return;
    root.style.background = state.activeItem && state.ambientColor
      ? "radial-gradient(circle at 20% 0%, " + state.ambientColor + ", transparent 60%)"
      : "";
    root.replaceChildren();

    if (state.isResolvingStreams) {
      var splash = document.createElement("div");
      splash.className = "tv-splash";
      var sTitle = document.createElement("h1");
      sTitle.className = "tv-splash-title";
      sTitle.textContent = (state.activeDetail && state.activeDetail.name) || (state.activeItem && (state.activeItem.name || state.activeItem.title)) || "Argus";
      var sEye = document.createElement("div");
      sEye.className = "tv-splash-eye";
      sEye.textContent = "◉";
      var sConn = document.createElement("div");
      sConn.className = "tv-splash-conn";
      sConn.textContent = "CONNECTING";
      var sCancel = document.createElement("button");
      sCancel.className = "tv-btn";
      sCancel.dataset.action = "cancel-resolve";
      sCancel.textContent = "✕ Cancel";
      splash.append(sTitle, sEye, sConn, sCancel);
      root.appendChild(splash);
      sCancel.focus();
      return;
    }

    if (state.activeItem) {
      var item = state.activeItem;
      var meta = state.activeDetail || item;
      var detail = document.createElement("div");
      detail.className = "tv-detail-hero";

      var bgImg = document.createElement("img");
      bgImg.className = "tv-hero-bg";
      bgImg.src = meta.background || item.background || meta.poster || item.poster || "";
      var scrimV = document.createElement("div");
      scrimV.className = "tv-hero-scrim-v";
      var scrimH = document.createElement("div");
      scrimH.className = "tv-hero-scrim-h";

      var backBtn = document.createElement("button");
      backBtn.id = "tv-back-btn";
      backBtn.className = "tv-btn tv-detail-back focusable";
      backBtn.dataset.action = "back";
      backBtn.textContent = "← Back";

      var content = document.createElement("div");
      content.className = "tv-hero-content";

      var pills = document.createElement("div");
      pills.className = "tv-pill-row";
      if (meta.type) pills.appendChild(makeChip(String(meta.type).toUpperCase(), false));
      if (meta.releaseInfo) pills.appendChild(makeChip(meta.releaseInfo, false));
      if (meta.imdbRating) pills.appendChild(makeChip("★ " + meta.imdbRating, true));
      if (Array.isArray(meta.genres)) {
        meta.genres.slice(0, 3).forEach(function (g) {
          pills.appendChild(makeChip(g, false));
        });
      }

      var h1 = document.createElement("h1");
      h1.className = "tv-hero-title";
      h1.textContent = meta.name || meta.title || item.id;

      var desc = document.createElement("p");
      desc.className = "tv-hero-desc";
      desc.textContent = state.statusMessage || meta.description || item.description || "No synopsis available.";

      var actions = document.createElement("div");
      actions.className = "tv-pill-row";
      var playBtn = document.createElement("button");
      playBtn.id = "tv-play-btn";
      playBtn.className = "tv-btn tv-btn-primary focusable";
      playBtn.dataset.action = "play";
      playBtn.textContent = state.isResolvingStreams ? "Finding Best Stream..." : "▶ Play";

      var pickBtn = document.createElement("button");
      pickBtn.className = "tv-btn focusable";
      pickBtn.dataset.action = "choose-stream";
      pickBtn.textContent = "Choose Stream";

      var wlBtn = document.createElement("button");
      var saved = isWatchlisted(item.id);
      wlBtn.className = "tv-btn focusable" + (saved ? " tv-btn-watchlisted" : "");
      wlBtn.dataset.action = "toggle-watchlist";
      wlBtn.dataset.itemId = item.id;
      wlBtn.textContent = saved ? "✓ In Watchlist" : "+ Watchlist";
      actions.append(playBtn, pickBtn, wlBtn);

      content.append(pills, h1, desc, actions);
      detail.append(bgImg, scrimV, scrimH, backBtn, content);
      root.appendChild(detail);

      var allVideos = meta.videos || [];
      if (allVideos.length > 0) {
        var seasonMap = {};
        allVideos.forEach(function (ep) {
          var s = Number(ep.season != null ? ep.season : 1);
          seasonMap[s] = true;
        });
        var seasons = Object.keys(seasonMap).map(Number).sort(function (a, b) {
          if (a === 0 && b !== 0) return 1;
          if (b === 0 && a !== 0) return -1;
          return a - b;
        });
        var activeSeason = state.selectedSeason !== null && seasonMap[state.selectedSeason]
          ? state.selectedSeason
          : (seasons.length > 0 ? seasons[0] : 1);
        var episodes = allVideos.filter(function (ep) {
          return Number(ep.season != null ? ep.season : 1) === activeSeason;
        }).slice(0, 40);

        var epSec = document.createElement("section");
        epSec.className = "tv-row";
        var epH2 = document.createElement("h2");
        epH2.textContent = seasons.length > 1
          ? ("Episodes (" + allVideos.length + " · " + seasons.length + " Seasons)")
          : ("Episodes (" + allVideos.length + ")");
        epSec.appendChild(epH2);

        if (seasons.length > 1) {
          var tabRow = document.createElement("div");
          tabRow.className = "tv-season-tabs";
          seasons.forEach(function (sNum) {
            var tab = document.createElement("button");
            tab.className = "tv-season-tab focusable" + (sNum === activeSeason ? " is-active" : "");
            tab.dataset.action = "select-season";
            tab.dataset.season = String(sNum);
            tab.textContent = sNum === 0 ? "Specials" : ("Season " + sNum);
            tabRow.appendChild(tab);
          });
          epSec.appendChild(tabRow);
        }

        var epList = document.createElement("div");
        epList.className = "tv-ep-list";
        episodes.forEach(function (ep) {
          var rowBtn = document.createElement("button");
          rowBtn.className = "tv-ep-row focusable";
          rowBtn.dataset.action = "play-ep";
          rowBtn.dataset.epId = item.id + ":" + (ep.season != null ? ep.season : 1) + ":" + (ep.episode || 1);
          var badge = document.createElement("span");
          badge.className = "tv-ep-badge";
          badge.textContent = "S" + (ep.season != null ? ep.season : 1) + "E" + (ep.episode || 1);
          var titleSpan = document.createElement("span");
          titleSpan.textContent = ep.title || ep.name || ("Episode " + (ep.episode || 1));
          rowBtn.append(badge, titleSpan);
          epList.appendChild(rowBtn);
        });
        epSec.appendChild(epList);
        root.appendChild(epSec);
      }

      if (state.streamPicker) {
        renderStreamPickerModal(root);
      } else {
        playBtn.focus();
      }
      return;
    }

    var header = document.createElement("header");
    header.className = "tv-glass-bar";
    var brand = document.createElement("span");
    brand.className = "tv-brand";
    brand.textContent = "ARGUS";

    var navPills = document.createElement("div");
    navPills.className = "tv-nav-pills";
    var homePill = document.createElement("button");
    homePill.className = "tv-nav-pill" + (state.activeTab === "home" ? " is-active" : "");
    homePill.dataset.action = "switch-tab";
    homePill.dataset.tab = "home";
    homePill.append(tvIcon("icon-home"), document.createTextNode("Home"));

    var wlPill = document.createElement("button");
    wlPill.className = "tv-nav-pill" + (state.activeTab === "watchlist" ? " is-active" : "");
    wlPill.dataset.action = "switch-tab";
    wlPill.dataset.tab = "watchlist";
    wlPill.append(tvIcon("icon-library"), document.createTextNode("Watchlist (" + state.watchlistIds.length + ")"));

    var addonsPill = document.createElement("button");
    addonsPill.className = "tv-nav-pill" + (state.activeTab === "addons" ? " is-active" : "");
    addonsPill.dataset.action = "switch-tab";
    addonsPill.dataset.tab = "addons";
    addonsPill.append(tvIcon("icon-compass"), document.createTextNode("Addons (" + state.addonUrls.length + ")"));

    var settingsPill = document.createElement("button");
    settingsPill.className = "tv-nav-pill" + (state.activeTab === "settings" ? " is-active" : "");
    settingsPill.dataset.action = "switch-tab";
    settingsPill.dataset.tab = "settings";
    settingsPill.append(tvIcon("icon-settings"), document.createTextNode("Settings"));

    navPills.append(homePill, wlPill, addonsPill, settingsPill);

    var searchWrap = document.createElement("div");
    searchWrap.className = "tv-search-wrap";
    var searchInput = document.createElement("input");
    searchInput.id = "tv-search-input";
    searchInput.className = "tv-search-input";
    searchInput.placeholder = "Search movies & series...";
    searchInput.value = state.searchQuery;
    searchInput.addEventListener("keydown", function (ev) {
      if (ev.key === "Enter") {
        ev.stopPropagation();
        state.activeTab = "home";
        runSearch(searchInput.value);
      }
    });
    var searchBtn = document.createElement("button");
    searchBtn.className = "tv-btn";
    searchBtn.dataset.action = "search";
    searchBtn.textContent = "Search";
    searchWrap.append(searchInput, searchBtn);

    var status = document.createElement("span");
    status.className = "tv-status";
    status.textContent = state.statusMessage || ((state.movies.length + state.series.length) + " titles · " + state.addonUrls.length + " addons");
    header.append(brand, navPills, searchWrap, status);
    root.appendChild(header);

    if (state.statusMessage) {
      var banner = document.createElement("div");
      banner.className = "tv-status-banner";
      banner.textContent = state.statusMessage;
      root.appendChild(banner);
    }

    if (state.activeTab === "addons") {
      renderAddonsTab(root);
      return;
    }
    if (state.activeTab === "settings") {
      renderSettingsTab(root);
      return;
    }

    var heroPool = state.movies.slice(0, 5);
    if (state.activeTab === "home" && heroPool.length > 0 && state.searchResults.length === 0) {
      var heroItem = heroPool[state.heroIndex % heroPool.length];
      var hero = document.createElement("section");
      hero.className = "tv-hero";

      var hImg = document.createElement("img");
      hImg.className = "tv-hero-bg";
      hImg.src = heroItem.background || heroItem.poster || "";
      var hScrimV = document.createElement("div");
      hScrimV.className = "tv-hero-scrim-v";
      var hScrimH = document.createElement("div");
      hScrimH.className = "tv-hero-scrim-h";

      var hContent = document.createElement("div");
      hContent.className = "tv-hero-content";

      var hPills = document.createElement("div");
      hPills.className = "tv-pill-row";
      var feat = document.createElement("span");
      feat.className = "tv-badge-featured";
      feat.textContent = "FEATURED";
      hPills.appendChild(feat);
      if (heroItem.releaseInfo) hPills.appendChild(makeChip(heroItem.releaseInfo, false));
      if (heroItem.imdbRating) hPills.appendChild(makeChip("★ " + heroItem.imdbRating, true));

      var hTitle = document.createElement("h1");
      hTitle.className = "tv-hero-title";
      hTitle.textContent = heroItem.name || heroItem.title || heroItem.id;

      var hDesc = document.createElement("p");
      hDesc.className = "tv-hero-desc";
      hDesc.textContent = heroItem.description || "";

      var hBtns = document.createElement("div");
      hBtns.className = "tv-pill-row";
      var inspectBtn = document.createElement("button");
      inspectBtn.id = "tv-hero-primary-btn";
      inspectBtn.className = "tv-btn tv-btn-primary focusable";
      inspectBtn.dataset.action = "inspect-hero";
      inspectBtn.append(tvIcon("icon-play"), document.createTextNode("Watch Now"));

      var heroWlBtn = document.createElement("button");
      heroWlBtn.id = "tv-hero-wl-btn";
      var heroSaved = isWatchlisted(heroItem.id);
      heroWlBtn.className = "tv-btn focusable" + (heroSaved ? " tv-btn-watchlisted" : "");
      heroWlBtn.dataset.action = "toggle-watchlist";
      heroWlBtn.dataset.itemId = heroItem.id;
      heroWlBtn.textContent = heroSaved ? "✓ In Watchlist" : "+ Watchlist";

      hBtns.append(inspectBtn, heroWlBtn);
      hContent.append(hPills, hTitle, hDesc, hBtns);
      hero.append(hImg, hScrimV, hScrimH, hContent);
      root.appendChild(hero);
    }

    var rows = getVisibleRows();
    if (state.activeTab === "watchlist" && rows.length === 0) {
      var empty = document.createElement("div");
      empty.className = "tv-empty-card";
      empty.textContent = "Your watchlist is empty. Select any movie or series and choose + Watchlist.";
      root.appendChild(empty);
      return;
    }

    rows.forEach(function (rowData, rIdx) {
      var section = document.createElement("section");
      section.className = "tv-row";
      var h2 = document.createElement("h2");
      h2.textContent = rowData.title;
      section.appendChild(h2);

      var track = document.createElement("div");
      track.className = "tv-track";
      rowData.items.forEach(function (item, cIdx) {
        var wrap = document.createElement("div");
        wrap.className = "tv-ranked-wrap";
        if (rowData.ranked) {
          var rank = document.createElement("span");
          rank.className = "tv-rank-num";
          rank.textContent = String(cIdx + 1);
          wrap.appendChild(rank);
        }

        var btn = document.createElement("button");
        var isFocused = rIdx === state.focusedRow && cIdx === state.focusedCol;
        btn.className = "tv-card focusable" + (rowData.wide ? " tv-card-wide" : "") + (isFocused ? " is-focused" : "");
        btn.dataset.row = String(rIdx);
        btn.dataset.col = String(cIdx);
        var img = document.createElement("img");
        img.src = (rowData.wide ? (item.background || item.poster) : item.poster) || "";
        btn.appendChild(img);

        if (rowData.wide) {
          var prog = Math.min(1, Math.max(0, Number(state.progressById[item.id] || 0)));
          var pct = document.createElement("span");
          pct.className = "tv-card-pct";
          pct.textContent = Math.round(prog * 100) + "%";
          btn.appendChild(pct);
          var barWrap = document.createElement("div");
          barWrap.className = "tv-card-progress";
          var bar = document.createElement("div");
          bar.className = "tv-card-progress-bar";
          bar.style.width = Math.round(prog * 100) + "%";
          barWrap.appendChild(bar);
          btn.appendChild(barWrap);
        } else if (item.imdbRating) {
          var rBadge = document.createElement("span");
          rBadge.className = "tv-card-rating";
          rBadge.textContent = "★ " + item.imdbRating;
          btn.appendChild(rBadge);
        }

        var title = document.createElement("span");
        title.className = "tv-card-title";
        title.textContent = item.name || item.title || item.id;
        btn.appendChild(title);
        wrap.appendChild(btn);
        track.appendChild(wrap);
      });
      section.appendChild(track);
      root.appendChild(section);
    });

    ensureSvgSprite();
    if (document.activeElement !== el("tv-search-input")) {
      if (state.focusZone === "nav") {
        var navBtns = root.querySelectorAll(".tv-nav-pill");
        var targetNav = navBtns[Math.min(navBtns.length - 1, Math.max(0, state.focusedNavIdx))];
        if (targetNav) targetNav.focus();
      } else if ((state.initialHeroFocused || state.focusZone === "hero") && state.activeTab === "home" && el("tv-hero-primary-btn")) {
        var heroBtn = state.focusedHeroIdx === 1 && el("tv-hero-wl-btn") ? el("tv-hero-wl-btn") : el("tv-hero-primary-btn");
        if (heroBtn) heroBtn.focus();
      } else {
        var activeCard = root.querySelector('.tv-card[data-row="' + state.focusedRow + '"][data-col="' + state.focusedCol + '"]');
        if (activeCard) {
          activeCard.focus();
          activeCard.scrollIntoView({ behavior: "smooth", block: "nearest", inline: "center" });
        }
      }
    }
  }

  function playStream(url, title) {
    var player = el("argus-tv-player");
    var video = el("argus-tv-video");
    if (!player || !video || !url) return;
    state.playingTitle = title || "Now Playing";
    ensurePlayerHud();
    player.style.display = "flex";
    video.src = url;
    video.playbackRate = Number(state.settings.defaultPlaybackSpeed) || 1.0;
    video.play().catch(function () {});
    updatePlayerHud();
    syncProgress(title, 5, 0);
  }

  function closePlayer() {
    var player = el("argus-tv-player");
    var video = el("argus-tv-video");
    if (video) { video.pause(); video.removeAttribute("src"); }
    if (player) player.style.display = "none";
  }

  function syncProgress(mediaKey, pos, dur) {
    if (!state.companionUrl) return;
    fetch(state.companionUrl + "/api/sync/progress", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ profileId: "default", mediaKey: mediaKey, positionSec: pos, durationSec: dur, deviceId: "smart-tv" })
    }).catch(function () {});
  }

  function isBackKey(e) {
    return e.key === "Escape" || e.key === "Back" || e.key === "Backspace" || e.keyCode === 10009 || e.keyCode === 461;
  }

  function handleKey(e) {
    if (document.activeElement && (document.activeElement.id === "tv-search-input" || document.activeElement.id === "tv-addon-input")) return;

    var player = el("argus-tv-player");
    if (player && player.style.display === "flex") {
      if (isBackKey(e)) {
        e.preventDefault();
        closePlayer();
      } else if (e.key === " ") {
        e.preventDefault();
        var v = el("argus-tv-video");
        if (v.paused) v.play(); else v.pause();
        updatePlayerHud();
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        var vl = el("argus-tv-video");
        if (vl) vl.currentTime = Math.max(0, (vl.currentTime || 0) - (Number(state.settings.seekBackStepSec) || 10));
        updatePlayerHud();
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        var vr = el("argus-tv-video");
        if (vr) vr.currentTime = (vr.currentTime || 0) + (Number(state.settings.seekForwardStepSec) || 10);
        updatePlayerHud();
      }
      return;
    }

    if (state.streamPicker) {
      if (isBackKey(e)) {
        e.preventDefault();
        state.streamPicker = null;
        render();
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        state.streamPicker.selectedIndex = Math.min(state.streamPicker.streams.length - 1, state.streamPicker.selectedIndex + 1);
        render();
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        state.streamPicker.selectedIndex = Math.max(0, state.streamPicker.selectedIndex - 1);
        render();
      } else if (e.key === "Enter") {
        e.preventDefault();
        var chosenStream = state.streamPicker.streams[state.streamPicker.selectedIndex];
        var pickerTitle = state.streamPicker.title;
        if (chosenStream && state.activePlayback) {
          state.activePlayback.currentIndex = state.streamPicker.selectedIndex;
          state.activePlayback.bingeGroup = chosenStream.bingeGroup;
          state.streamPicker = null;
          render();
          playStream(chosenStream.url, pickerTitle);
        }
      }
      return;
    }

    if (state.activeItem) {
      if (isBackKey(e)) {
        e.preventDefault();
        state.activeItem = null;
        state.activeDetail = null;
        state.selectedSeason = null;
        render();
      }
      return;
    }

    var hasHero = Boolean(el("tv-hero-primary-btn") && state.activeTab === "home");
    if (state.focusZone === "nav") {
      var navCount = document.querySelectorAll(".tv-nav-pill").length;
      if (e.key === "ArrowRight") {
        e.preventDefault();
        state.focusedNavIdx = Math.min(navCount - 1, state.focusedNavIdx + 1);
        render();
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        state.focusedNavIdx = Math.max(0, state.focusedNavIdx - 1);
        render();
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        state.focusZone = hasHero ? "hero" : "rows";
        render();
      } else if (e.key === "Enter") {
        var navTarget = document.querySelectorAll(".tv-nav-pill")[state.focusedNavIdx];
        if (navTarget) { e.preventDefault(); navTarget.click(); }
      }
      return;
    }
    if (state.focusZone === "hero" && hasHero) {
      if (e.key === "ArrowRight") {
        e.preventDefault();
        state.focusedHeroIdx = 1;
        render();
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        state.focusedHeroIdx = 0;
        render();
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        state.initialHeroFocused = false;
        state.focusZone = "nav";
        render();
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        state.initialHeroFocused = false;
        state.focusZone = "rows";
        state.focusedRow = 0;
        render();
      } else if (e.key === "Enter") {
        var hBtn = state.focusedHeroIdx === 1 ? el("tv-hero-wl-btn") : el("tv-hero-primary-btn");
        if (hBtn) { e.preventDefault(); hBtn.click(); }
      }
      return;
    }
    var rows = getVisibleRows().map(function (r) { return r.items; });
    if (rows.length === 0) return;
    var currentRow = rows[state.focusedRow] || [];
    if (e.key === "ArrowRight") {
      e.preventDefault();
      state.initialHeroFocused = false;
      state.focusZone = "rows";
      state.focusedCol = Math.min(currentRow.length - 1, state.focusedCol + 1);
      render();
    } else if (e.key === "ArrowLeft") {
      e.preventDefault();
      state.initialHeroFocused = false;
      state.focusZone = "rows";
      state.focusedCol = Math.max(0, state.focusedCol - 1);
      render();
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      state.initialHeroFocused = false;
      state.focusZone = "rows";
      state.focusedRow = Math.min(rows.length - 1, state.focusedRow + 1);
      state.focusedCol = Math.min((rows[state.focusedRow] || []).length - 1, state.focusedCol);
      render();
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      state.initialHeroFocused = false;
      if (state.focusedRow === 0) {
        state.focusZone = hasHero ? "hero" : "nav";
      } else {
        state.focusedRow = Math.max(0, state.focusedRow - 1);
        state.focusedCol = Math.min((rows[state.focusedRow] || []).length - 1, state.focusedCol);
      }
      render();
    } else if (e.key === "Enter") {
      var item = currentRow[state.focusedCol];
      if (item) {
        e.preventDefault();
        openDetail(item);
      }
    }
  }

  document.addEventListener("click", function (e) {
    var btn = e.target.closest("button");
    if (!btn) return;
    var action = btn.dataset.action;
    if (action === "back") {
      state.activeItem = null;
      state.activeDetail = null;
      state.selectedSeason = null;
      render();
    } else if (action === "switch-tab") {
      state.activeTab = btn.dataset.tab || "home";
      state.focusedRow = 0;
      state.focusedCol = 0;
      render();
    } else if (action === "switch-settings-cat") {
      state.activeSettingsCategory = btn.dataset.cat || "playback";
      render();
    } else if (action === "toggle-watchlist") {
      toggleWatchlist(btn.dataset.itemId);
      render();
    } else if (action === "toggle-auto-best") {
      state.autoPlayBestStream = !state.autoPlayBestStream;
      saveAutoplayPrefs();
      render();
    } else if (action === "toggle-auto-next") {
      state.autoPlayNextEpisode = !state.autoPlayNextEpisode;
      saveAutoplayPrefs();
      render();
    } else if (action === "toggle-setting") {
      var sKey = btn.dataset.settingKey;
      if (sKey) {
        state.settings[sKey] = !state.settings[sKey];
        saveSettings();
        render();
      }
    } else if (action === "cycle-setting") {
      var cKey = btn.dataset.settingKey;
      try {
        var opts = JSON.parse(btn.dataset.options || "[]");
        if (cKey && opts.length > 0) {
          var curIdx = opts.indexOf(state.settings[cKey]);
          state.settings[cKey] = opts[(curIdx + 1) % opts.length];
          saveSettings();
          render();
        }
      } catch (_) {}
    } else if (action === "reset-settings") {
      state.settings = Object.assign({}, DEFAULT_SETTINGS);
      saveSettings();
      render();
    } else if (action === "install-addon") {
      var addonInput = el("tv-addon-input");
      var base = normalizeAddonBase(addonInput ? addonInput.value : "");
      if (base && state.addonUrls.indexOf(base) === -1) {
        state.addonUrls.push(base);
        saveAddons();
        loadAddonManifestsAndCatalogs();
      }
      render();
    } else if (action === "remove-addon") {
      var target = normalizeAddonBase(btn.dataset.addonUrl);
      state.addonUrls = state.addonUrls.filter(function (u) { return normalizeAddonBase(u) !== target; });
      delete state.addonManifests[target];
      saveAddons();
      loadAddonManifestsAndCatalogs();
      render();
    } else if (action === "cancel-resolve") {
      state.isResolvingStreams = false;
      state.statusMessage = "";
      render();
    } else if (action === "close-picker") {
      state.streamPicker = null;
      render();
    } else if (action === "pick-stream") {
      var sIdx = Number(btn.dataset.streamIndex || 0);
      if (state.streamPicker && state.streamPicker.streams[sIdx] && state.activePlayback) {
        var picked = state.streamPicker.streams[sIdx];
        var title = state.streamPicker.title;
        state.activePlayback.currentIndex = sIdx;
        state.activePlayback.bingeGroup = picked.bingeGroup;
        state.streamPicker = null;
        render();
        playStream(picked.url, title);
      }
    } else if (action === "hud-back") {
      closePlayer();
    } else if (action === "hud-playpause") {
      var v = el("argus-tv-video");
      if (v) {
        if (v.paused) v.play().catch(function () {});
        else v.pause();
        updatePlayerHud();
      }
    } else if (action === "select-season") {
      state.selectedSeason = Number(btn.dataset.season);
      render();
    } else if (action === "search") {
      var input = el("tv-search-input");
      state.activeTab = "home";
      runSearch(input ? input.value : "");
    } else if (action === "inspect-hero") {
      var heroPool = state.movies.slice(0, 5);
      var hero = heroPool[state.heroIndex % heroPool.length] || null;
      if (hero) openDetail(hero);
    } else if (action === "play" && state.activeItem) {
      playMedia(state.activeItem, state.activeDetail, null, false);
    } else if (action === "choose-stream" && state.activeItem) {
      playMedia(state.activeItem, state.activeDetail, null, true);
    } else if (action === "play-ep" && state.activeItem) {
      playMedia(state.activeItem, state.activeDetail, btn.dataset.epId, false);
    } else if (btn.dataset.row !== undefined) {
      var r = Number(btn.dataset.row);
      var c = Number(btn.dataset.col);
      var rows = getVisibleRows().map(function (row) { return row.items; });
      var chosen = (rows[r] || [])[c] || null;
      if (chosen) openDetail(chosen);
    }
  });

  window.addEventListener("keydown", handleKey);

  Promise.all([
    fetch("https://v3-cinemeta.strem.io/catalog/movie/top.json").then(function (r) { return r.json(); }).catch(function () { return { metas: [] }; }),
    fetch("https://v3-cinemeta.strem.io/catalog/series/top.json").then(function (r) { return r.json(); }).catch(function () { return { metas: [] }; })
  ]).then(function (res) {
    state.movies = (res[0].metas || []).slice(0, 18);
    state.series = (res[1].metas || []).slice(0, 18);
    loadAddonManifestsAndCatalogs();
    fetchCompanionPageSpec();
    render();
  });
})();
