/* Shared by the static download page and its release acceptance tests. */
(function (root) {
  const patterns = {
    mac: /^Argus-aarch64\.dmg$/i,
    windows: /^Argus-windows-x64-setup\.exe$/i,
    linux: /^Argus-linux-x64\.AppImage$/i,
    android: /^Argus-android-arm64\.apk$/i,
    projector: /^Argus-SmartProjector-AndroidTV\.apk$/i,
    ios: /^Argus-iOS-iPadOS\.ipa$/i,
  };
  function selectAsset(release, platform) {
    if (
      !release ||
      release.draft ||
      release.prerelease ||
      !/^v\d+\.\d+\.\d+$/.test(release.tag_name)
    )
      return null;
    return (
      (release.assets || []).find((asset) => {
        if (!patterns[platform]?.test(asset.name)) return false;
        try {
          const url = new URL(asset.browser_download_url);
          return (
            url.origin === "https://github.com" &&
            url.pathname ===
              `/archiboltmusk/Argus/releases/download/${release.tag_name}/${asset.name}`
          );
        } catch {
          return false;
        }
      }) || null
    );
  }
  function detectPlatform(ua) {
    if (/android/i.test(ua)) return /TV|AFT|projector/i.test(ua) ? "projector" : "android";
    if (/iPhone|iPad|iPod/i.test(ua)) return "ios";
    if (/Windows/i.test(ua)) return "windows";
    if (/Macintosh|Mac OS X/i.test(ua)) return "mac";
    if (/Linux/i.test(ua)) return /aarch64|armv/i.test(ua) ? null : "linux";
    return null;
  }
  const PLATFORM_CATALOG = [
    { id: "mac", label: "macOS (Apple Silicon)", ext: ".dmg", pattern: patterns.mac, minOs: "macOS 12+" },
    { id: "windows", label: "Windows (x64)", ext: ".exe", pattern: patterns.windows, minOs: "Windows 10+" },
    { id: "linux", label: "Linux (x64 AppImage)", ext: ".AppImage", pattern: patterns.linux, minOs: "glibc 2.31+" },
    { id: "android", label: "Android Phone & Tablet", ext: ".apk", pattern: patterns.android, minOs: "Android 8.0+" },
    { id: "projector", label: "Android TV & Smart Projector", ext: ".apk", pattern: patterns.projector, minOs: "Android TV 8.0+" },
    { id: "ios", label: "iPhone & iPad (AltStore / IPA)", ext: ".ipa", pattern: patterns.ios, minOs: "iOS 16.0+" },
  ];

  function selectAllAssets(release) {
    if (!release || release.draft || release.prerelease || !/^v\d+\.\d+\.\d+$/.test(release.tag_name)) {
      return [];
    }
    return PLATFORM_CATALOG.map((item) => {
      const asset = selectAsset(release, item.id);
      return asset ? { ...item, asset } : null;
    }).filter(Boolean);
  }

  function detectPlatformDetails(ua) {
    const id = detectPlatform(ua);
    const meta = PLATFORM_CATALOG.find((item) => item.id === id) || null;
    const isFireTv = /\bAFT[A-Z0-9]*\b/i.test(ua || "");
    return { id, meta, isFireTv };
  }

  function formatBytes(bytes) {
    if (!Number.isFinite(bytes) || bytes <= 0) return "";
    if (bytes >= 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }

  root.ArgusDownloads = {
    selectAsset,
    detectPlatform,
    selectAllAssets,
    detectPlatformDetails,
    formatBytes,
    PLATFORM_CATALOG,
  };
})(globalThis);
