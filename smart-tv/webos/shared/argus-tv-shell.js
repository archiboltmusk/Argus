(function () {
  var state = {
    companionUrl: localStorage.getItem("argus.tv.companionUrl") || "",
    movies: [],
    series: [],
    focusedRow: 0,
    focusedCol: 0,
    activeItem: null
  };

  function el(id) { return document.getElementById(id); }

  function render() {
    var root = el("argus-tv-root");
    if (!root) return;
    root.replaceChildren();

    if (state.activeItem) {
      var item = state.activeItem;
      var detail = document.createElement("div");
      detail.className = "tv-detail";

      var backBtn = document.createElement("button");
      backBtn.id = "tv-back-btn";
      backBtn.className = "tv-btn focusable";
      backBtn.dataset.action = "back";
      backBtn.textContent = "← Back";
      detail.appendChild(backBtn);

      var row = document.createElement("div");
      row.className = "tv-detail-row";
      var poster = document.createElement("img");
      poster.className = "tv-detail-poster";
      poster.src = item.poster || "";
      row.appendChild(poster);

      var meta = document.createElement("div");
      meta.className = "tv-detail-meta";
      var h1 = document.createElement("h1");
      h1.textContent = item.name || item.title || item.id;
      var desc = document.createElement("p");
      desc.className = "tv-desc";
      desc.textContent = item.description || "No synopsis available.";
      var playBtn = document.createElement("button");
      playBtn.id = "tv-play-btn";
      playBtn.className = "tv-btn tv-btn-primary focusable";
      playBtn.dataset.action = "play";
      playBtn.textContent = "Play";
      meta.append(h1, desc, playBtn);
      row.appendChild(meta);
      detail.appendChild(row);
      root.appendChild(detail);
      playBtn.focus();
      return;
    }

    var header = document.createElement("header");
    header.className = "tv-header";
    var brand = document.createElement("span");
    brand.className = "tv-brand";
    brand.textContent = "ARGUS";
    var status = document.createElement("span");
    status.className = "tv-status";
    status.textContent = (state.movies.length + state.series.length) + " titles";
    header.append(brand, status);
    root.appendChild(header);

    var rows = [
      { title: "Top Movies", items: state.movies },
      { title: "Top Series", items: state.series }
    ];

    rows.forEach(function (rowData, rIdx) {
      var section = document.createElement("section");
      section.className = "tv-row";
      var h2 = document.createElement("h2");
      h2.textContent = rowData.title;
      section.appendChild(h2);

      var track = document.createElement("div");
      track.className = "tv-track";
      rowData.items.forEach(function (item, cIdx) {
        var btn = document.createElement("button");
        var isFocused = rIdx === state.focusedRow && cIdx === state.focusedCol;
        btn.className = "tv-card focusable" + (isFocused ? " is-focused" : "");
        btn.dataset.row = String(rIdx);
        btn.dataset.col = String(cIdx);
        var img = document.createElement("img");
        img.src = item.poster || "";
        var title = document.createElement("span");
        title.className = "tv-card-title";
        title.textContent = item.name || item.title || item.id;
        btn.append(img, title);
        track.appendChild(btn);
      });
      section.appendChild(track);
      root.appendChild(section);
    });

    var activeCard = root.querySelector('.tv-card[data-row="' + state.focusedRow + '"][data-col="' + state.focusedCol + '"]');
    if (activeCard) {
      activeCard.focus();
      activeCard.scrollIntoView({ behavior: "smooth", block: "nearest", inline: "center" });
    }
  }

  function playStream(url, title) {
    var player = el("argus-tv-player");
    var video = el("argus-tv-video");
    if (!player || !video || !url) return;
    player.style.display = "flex";
    video.src = url;
    video.play().catch(function () {});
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
    var player = el("argus-tv-player");
    if (player && player.style.display === "flex") {
      if (isBackKey(e)) {
        e.preventDefault();
        closePlayer();
      } else if (e.key === " ") {
        e.preventDefault();
        var v = el("argus-tv-video");
        if (v.paused) v.play(); else v.pause();
      }
      return;
    }

    if (state.activeItem) {
      if (isBackKey(e)) {
        e.preventDefault();
        state.activeItem = null;
        render();
      }
      return;
    }

    var rows = [state.movies, state.series];
    var currentRow = rows[state.focusedRow] || [];
    if (e.key === "ArrowRight") {
      e.preventDefault();
      state.focusedCol = Math.min(currentRow.length - 1, state.focusedCol + 1);
      render();
    } else if (e.key === "ArrowLeft") {
      e.preventDefault();
      state.focusedCol = Math.max(0, state.focusedCol - 1);
      render();
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      state.focusedRow = Math.min(rows.length - 1, state.focusedRow + 1);
      state.focusedCol = Math.min((rows[state.focusedRow] || []).length - 1, state.focusedCol);
      render();
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      state.focusedRow = Math.max(0, state.focusedRow - 1);
      state.focusedCol = Math.min((rows[state.focusedRow] || []).length - 1, state.focusedCol);
      render();
    } else if (e.key === "Enter") {
      var item = currentRow[state.focusedCol];
      if (item) {
        e.preventDefault();
        state.activeItem = item;
        render();
      }
    }
  }

  document.addEventListener("click", function (e) {
    var btn = e.target.closest("button");
    if (!btn) return;
    var action = btn.dataset.action;
    if (action === "back") {
      state.activeItem = null;
      render();
    } else if (action === "play" && state.activeItem && state.activeItem.streamUrl) {
      playStream(state.activeItem.streamUrl, state.activeItem.id);
    } else if (btn.dataset.row !== undefined) {
      var r = Number(btn.dataset.row);
      var c = Number(btn.dataset.col);
      var rows = [state.movies, state.series];
      state.activeItem = (rows[r] || [])[c] || null;
      render();
    }
  });

  window.addEventListener("keydown", handleKey);

  Promise.all([
    fetch("https://v3-cinemeta.strem.io/catalog/movie/top.json").then(function (r) { return r.json(); }).catch(function () { return { metas: [] }; }),
    fetch("https://v3-cinemeta.strem.io/catalog/series/top.json").then(function (r) { return r.json(); }).catch(function () { return { metas: [] }; })
  ]).then(function (res) {
    state.movies = (res[0].metas || []).slice(0, 18);
    state.series = (res[1].metas || []).slice(0, 18);
    render();
  });
})();
