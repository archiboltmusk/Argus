(function () {
  if (typeof window === "undefined") return;
  var isWebOS = /Web0S|WebOS|NetCast/i.test(navigator.userAgent || "") || typeof window.webOS !== "undefined";
  if (!isWebOS) return;

  window.__argusWebOSBridge = {
    platform: "webos",
    platformBack: function () {
      try {
        if (window.webOS && typeof window.webOS.platformBack === "function") {
          window.webOS.platformBack();
          return true;
        }
      } catch (_) {}
      return false;
    }
  };

  // Map LG Magic Remote Back key (461) to Escape so Argus navigation handles Back cleanly
  window.addEventListener("keydown", function (e) {
    if (e.keyCode === 461 || e.key === "XF86Back" || e.key === "GoBack") {
      e.preventDefault();
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", keyCode: 27, bubbles: true }));
    }
  }, true);

  document.addEventListener("webOSRelaunch", function (e) {
    if (e && e.detail && e.detail.url) {
      window.dispatchEvent(new CustomEvent("argus:tv-relaunch", { detail: e.detail }));
    }
  });
})();
