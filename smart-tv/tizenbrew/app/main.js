(function () {
  var STORAGE_KEY = "argus.tizenbrew.host";
  var input = document.getElementById("hostInput");
  var btn = document.getElementById("launchBtn");
  var status = document.getElementById("status");

  try {
    if (window.tizen && window.tizen.tvinputdevice && typeof window.tizen.tvinputdevice.registerKeyBatch === "function") {
      window.tizen.tvinputdevice.registerKeyBatch([
        "MediaPlay", "MediaPause", "MediaPlayPause", "MediaStop",
        "MediaRewind", "MediaFastForward", "ColorF0Red", "ColorF1Green",
        "ColorF2Yellow", "ColorF3Blue", "Info"
      ]);
    }
  } catch (_) {}

  var saved = "";
  try { saved = localStorage.getItem(STORAGE_KEY) || ""; } catch (_) {}
  if (saved) {
    input.value = saved;
    status.textContent = "Connecting to " + saved + "...";
    window.setTimeout(function () {
      window.location.href = saved;
    }, 600);
  }

  function normalizeTarget(raw) {
    var trimmed = String(raw || "").trim();
    if (!trimmed) return "";
    if (!/^https?:\/\//i.test(trimmed)) trimmed = "http://" + trimmed;
    if (!/index-tv\.html$/i.test(trimmed) && !/\/$/.test(trimmed)) {
      if (!/:\d+$/.test(trimmed)) trimmed += ":11471";
      trimmed += "/index-tv.html";
    } else if (/\/$/.test(trimmed)) {
      trimmed += "index-tv.html";
    }
    return trimmed;
  }

  btn.addEventListener("click", function () {
    var url = normalizeTarget(input.value);
    if (!url) {
      status.textContent = "Please enter your Argus LAN IP or URL.";
      return;
    }
    try { localStorage.setItem(STORAGE_KEY, url); } catch (_) {}
    status.textContent = "Launching " + url + "...";
    window.location.href = url;
  });

  window.addEventListener("keydown", function (e) {
    if (e.keyCode === 10009) {
      try { window.tizen.application.getCurrentApplication().exit(); } catch (_) {}
    }
  });
})();
