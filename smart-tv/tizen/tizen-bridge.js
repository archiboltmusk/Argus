(function () {
  if (typeof window === "undefined") return;
  var isTizen = /Tizen/i.test(navigator.userAgent || "") || typeof window.tizen !== "undefined";
  if (!isTizen) return;

  var REMOTE_KEYS = [
    "MediaPlay",
    "MediaPause",
    "MediaPlayPause",
    "MediaStop",
    "MediaRewind",
    "MediaFastForward",
    "ColorF0Red",
    "ColorF1Green",
    "ColorF2Yellow",
    "ColorF3Blue",
    "Info"
  ];

  try {
    if (window.tizen && window.tizen.tvinputdevice) {
      if (typeof window.tizen.tvinputdevice.registerKeyBatch === "function") {
        window.tizen.tvinputdevice.registerKeyBatch(REMOTE_KEYS);
      } else if (typeof window.tizen.tvinputdevice.registerKey === "function") {
        REMOTE_KEYS.forEach(function (k) {
          try { window.tizen.tvinputdevice.registerKey(k); } catch (_) {}
        });
      }
    }
  } catch (_) {}

  try {
    if (window.tizen && window.tizen.power && typeof window.tizen.power.request === "function") {
      window.tizen.power.request("SCREEN", "SCREEN_NORMAL");
    }
  } catch (_) {}

  // Map Samsung Tizen Back (10009) and MediaPlayPause (10252) to standard browser keys
  window.addEventListener("keydown", function (e) {
    if (e.keyCode === 10009) {
      e.preventDefault();
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", keyCode: 27, bubbles: true }));
    } else if (e.keyCode === 10252) {
      e.preventDefault();
      window.dispatchEvent(new KeyboardEvent("keydown", { key: " ", keyCode: 32, bubbles: true }));
    }
  }, true);
})();
