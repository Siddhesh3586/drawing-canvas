(function () {
  "use strict";

  var canvas = document.getElementById("board");
  var ctx = canvas.getContext("2d", { willReadFrequently: true });
  var paper = document.getElementById("paper");
  var hint = document.getElementById("hint");
  var cursorEl = document.getElementById("brushCursor");
  var W = canvas.width, H = canvas.height;

  var LS_DRAW = "chitradost.drawing.v1";
  var LS_META = "chitradost.meta.v1";
  var LS_GALLERY = "chitradost.gallery.v1";

  var PALETTE = [
    "#26221b", "#c8552e", "#e07b39", "#d9a441", "#f2d16b", "#7a9a3d",
    "#3d7a44", "#17635d", "#2a9d8f", "#3a6ea5", "#274c77", "#6d597a",
    "#b56576", "#e56b6f", "#eaac8b", "#8a5a3b", "#9c9c94", "#ffffff"
  ];
  var PAPER_BG = { cream: "#fffaf0", white: "#ffffff", grid: "#fffdf6", dots: "#fffaf0", chalk: "#2c3531" };

  var state = {
    tool: "pen",
    color: "#c8552e",
    size: 6,
    opacity: 1,
    paper: "cream",
    strokes: 0,
    colorsUsed: {},
    recent: []
  };

  var undoStack = [], redoStack = [];
  var drawing = false, startPt = null, lastPt = null, lastMid = null, snapshot = null;
  var toastTimer = null, saveTimer = null, clearArmed = false, clearTimer = null;

  /* ---------- helpers ---------- */
  function $(id) { return document.getElementById(id); }
  function toast(msg) {
    var t = $("toast");
    t.textContent = msg;
    t.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.classList.remove("show"); }, 2600);
  }
  function hexToRgba(hex, a) {
    var n = parseInt(hex.slice(1), 16);
    return "rgba(" + ((n >> 16) & 255) + "," + ((n >> 8) & 255) + "," + (n & 255) + "," + a + ")";
  }
  function countUp(el, to) {
    var from = parseInt(el.textContent, 10) || 0;
    if (from === to) { el.textContent = to; return; }
    var t0 = null, dur = 550;
    function step(ts) {
      if (!t0) t0 = ts;
      var p = Math.min(1, (ts - t0) / dur);
      var eased = 1 - Math.pow(1 - p, 3);
      el.textContent = Math.round(from + (to - from) * eased);
      if (p < 1) requestAnimationFrame(step);
    }
    requestAnimationFrame(step);
  }
  function refreshStats() {
    countUp($("statStrokes"), state.strokes);
    countUp($("statColors"), Object.keys(state.colorsUsed).length);
    countUp($("statSaved"), loadGallery().length);
  }
  function refreshUndo() {
    $("undoBtn").disabled = undoStack.length === 0;
    $("redoBtn").disabled = redoStack.length === 0;
  }
  function pushUndo() {
    undoStack.push(canvas.toDataURL("image/png"));
    if (undoStack.length > 30) undoStack.shift();
    redoStack = [];
    refreshUndo();
  }
  function restore(dataUrl, done) {
    var img = new Image();
    img.onload = function () {
      ctx.save();
      ctx.globalCompositeOperation = "source-over";
      ctx.clearRect(0, 0, W, H);
      ctx.drawImage(img, 0, 0, W, H);
      ctx.restore();
      if (done) done();
    };
    img.src = dataUrl;
  }
  function scheduleAutosave() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(function () {
      try {
        localStorage.setItem(LS_DRAW, canvas.toDataURL("image/png"));
        localStorage.setItem(LS_META, JSON.stringify({
          strokes: state.strokes, colorsUsed: state.colorsUsed,
          paper: state.paper, color: state.color, size: state.size
        }));
        $("autosaveNote").textContent = "Autosaved ✓ — page band karke aao, drawing yahin milegi.";
      } catch (e) {
        $("autosaveNote").textContent = "Autosave full ho gaya — PNG download karke sambhal lo.";
      }
    }, 450);
  }
  function markDrawn() {
    hint.classList.add("gone");
    state.strokes += 1;
    if (state.tool !== "eraser") state.colorsUsed[state.color] = true;
    refreshStats();
    scheduleAutosave();
  }

  /* ---------- colour UI ---------- */
  var swWrap = $("swatches");
  PALETTE.forEach(function (c) {
    var b = document.createElement("button");
    b.type = "button";
    b.className = "swatch" + (c === state.color ? " is-active" : "");
    b.style.background = c;
    b.dataset.color = c;
    b.setAttribute("aria-label", "Colour " + c);
    b.addEventListener("click", function () { setColor(c, true); });
    swWrap.appendChild(b);
  });
  function setColor(c, remember) {
    state.color = c.toLowerCase();
    $("currentDot").style.background = state.color;
    $("currentDot").style.transform = "scale(1.35)";
    setTimeout(function () { $("currentDot").style.transform = ""; }, 220);
    $("hexLabel").textContent = state.color.toUpperCase();
    $("customColor").value = state.color;
    $("sizeDot").style.background = state.color;
    Array.prototype.forEach.call(swWrap.children, function (el) {
      el.classList.toggle("is-active", el.dataset.color === state.color);
    });
    if (remember) {
      state.recent = [state.color].concat(state.recent.filter(function (x) { return x !== state.color; })).slice(0, 6);
      renderRecent();
    }
    if (state.tool === "eraser") setTool("pen");
  }
  function renderRecent() {
    var row = $("recentRow"), dots = $("recentDots");
    row.hidden = state.recent.length === 0;
    dots.innerHTML = "";
    state.recent.forEach(function (c) {
      var b = document.createElement("button");
      b.type = "button"; b.style.background = c;
      b.setAttribute("aria-label", "Recent colour " + c);
      b.addEventListener("click", function () { setColor(c, false); });
      dots.appendChild(b);
    });
  }
  $("customColor").addEventListener("input", function (e) { setColor(e.target.value, false); });
  $("customColor").addEventListener("change", function (e) { setColor(e.target.value, true); });

  /* ---------- tools ---------- */
  function setTool(tool) {
    state.tool = tool;
    document.querySelectorAll(".tool").forEach(function (el) {
      var on = el.dataset.tool === tool;
      el.classList.toggle("is-active", on);
      el.setAttribute("aria-pressed", on ? "true" : "false");
    });
  }
  document.querySelectorAll(".tool").forEach(function (el) {
    el.addEventListener("click", function () { setTool(el.dataset.tool); });
  });

  /* ---------- brush controls ---------- */
  function refreshBrushUI() {
    $("sizeLabel").textContent = state.size + " px";
    $("sizeRange").value = state.size;
    $("opacityLabel").textContent = Math.round(state.opacity * 100) + "%";
    var d = Math.max(4, Math.min(40, state.size));
    var dot = $("sizeDot");
    dot.style.width = d + "px"; dot.style.height = d + "px";
    dot.style.opacity = state.opacity;
  }
  $("sizeRange").addEventListener("input", function (e) { state.size = +e.target.value; refreshBrushUI(); });
  $("opacityRange").addEventListener("input", function (e) { state.opacity = +e.target.value / 100; refreshBrushUI(); });

  /* ---------- paper ---------- */
  function setPaper(name) {
    state.paper = name;
    paper.className = "paper paper-" + name;
    document.querySelectorAll("#paperPicker button").forEach(function (el) {
      var on = el.dataset.paper === name;
      el.classList.toggle("is-active", on);
      el.setAttribute("aria-pressed", on ? "true" : "false");
    });
    scheduleAutosave();
  }
  document.querySelectorAll("#paperPicker button").forEach(function (el) {
    el.addEventListener("click", function () { setPaper(el.dataset.paper); });
  });

  /* ---------- drawing ---------- */
  function pos(e) {
    var r = canvas.getBoundingClientRect();
    return {
      x: (e.clientX - r.left) * (W / r.width),
      y: (e.clientY - r.top) * (H / r.height),
      pressure: e.pressure && e.pressure > 0 ? e.pressure : 0.5
    };
  }
  function strokeStyle() {
    if (state.tool === "eraser") return "rgba(0,0,0,1)";
    var a = state.opacity * (state.tool === "marker" ? 0.45 : 1);
    return hexToRgba(state.color, a);
  }
  function lineWidth(p) {
    var base = state.tool === "marker" ? state.size * 2.4 : state.size;
    if (state.tool === "eraser") base = state.size * 2.2;
    return Math.max(1, base * (0.55 + p.pressure));
  }
  function applyCtx(p) {
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.strokeStyle = strokeStyle();
    ctx.fillStyle = strokeStyle();
    ctx.lineWidth = lineWidth(p);
    ctx.globalCompositeOperation = state.tool === "eraser" ? "destination-out" : "source-over";
  }
  function drawShape(a, b) {
    ctx.save();
    applyCtx(b);
    ctx.beginPath();
    if (state.tool === "line") { ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); }
    else if (state.tool === "rect") { ctx.rect(a.x, a.y, b.x - a.x, b.y - a.y); }
    else if (state.tool === "circle") {
      ctx.ellipse((a.x + b.x) / 2, (a.y + b.y) / 2, Math.abs(b.x - a.x) / 2, Math.abs(b.y - a.y) / 2, 0, 0, Math.PI * 2);
    }
    ctx.stroke();
    ctx.restore();
  }

  function floodFill(sx, sy) {
    sx = Math.floor(sx); sy = Math.floor(sy);
    if (sx < 0 || sy < 0 || sx >= W || sy >= H) return;
    var img = ctx.getImageData(0, 0, W, H);
    var d = img.data;
    var idx = (sy * W + sx) * 4;
    var tr = d[idx], tg = d[idx + 1], tb = d[idx + 2], ta = d[idx + 3];
    var n = parseInt(state.color.slice(1), 16);
    var fr = (n >> 16) & 255, fg = (n >> 8) & 255, fb = n & 255;
    var fa = Math.round(255 * state.opacity);
    if (Math.abs(tr - fr) < 8 && Math.abs(tg - fg) < 8 && Math.abs(tb - fb) < 8 && Math.abs(ta - fa) < 8) return;
    var tol = 42;
    function match(i) {
      return Math.abs(d[i] - tr) <= tol && Math.abs(d[i + 1] - tg) <= tol &&
             Math.abs(d[i + 2] - tb) <= tol && Math.abs(d[i + 3] - ta) <= tol;
    }
    var stack = [[sx, sy]], seen = new Uint8Array(W * H);
    while (stack.length) {
      var pt = stack.pop(), x = pt[0], y = pt[1];
      var rowBase = y * W;
      var x1 = x;
      while (x1 >= 0 && !seen[rowBase + x1] && match((rowBase + x1) * 4)) x1--;
      x1++;
      var spanUp = false, spanDown = false;
      for (var cx = x1; cx < W; cx++) {
        var p = rowBase + cx;
        if (seen[p] || !match(p * 4)) break;
        seen[p] = 1;
        var i = p * 4;
        d[i] = fr; d[i + 1] = fg; d[i + 2] = fb; d[i + 3] = fa;
        if (y > 0) {
          var up = p - W;
          if (!seen[up] && match(up * 4)) { if (!spanUp) { stack.push([cx, y - 1]); spanUp = true; } }
          else spanUp = false;
        }
        if (y < H - 1) {
          var dn = p + W;
          if (!seen[dn] && match(dn * 4)) { if (!spanDown) { stack.push([cx, y + 1]); spanDown = true; } }
          else spanDown = false;
        }
      }
    }
    ctx.putImageData(img, 0, 0);
  }

  canvas.addEventListener("pointerdown", function (e) {
    e.preventDefault();
    canvas.setPointerCapture(e.pointerId);
    var p = pos(e);
    pushUndo();
    drawing = true;
    startPt = p; lastPt = p; lastMid = p;
    if (state.tool === "fill") {
      floodFill(p.x, p.y);
      drawing = false;
      markDrawn();
      return;
    }
    if (state.tool === "line" || state.tool === "rect" || state.tool === "circle") {
      snapshot = canvas.toDataURL("image/png");
      return;
    }
    ctx.save();
    applyCtx(p);
    ctx.beginPath();
    ctx.arc(p.x, p.y, lineWidth(p) / 2, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  });

  canvas.addEventListener("pointermove", function (e) {
    var p = pos(e);
    // brush cursor ring
    var r = canvas.getBoundingClientRect();
    var ring = Math.max(6, (state.tool === "eraser" || state.tool === "marker" ? state.size * 2.3 : state.size) * (r.width / W));
    cursorEl.style.display = e.pointerType === "touch" ? "none" : "block";
    cursorEl.style.width = ring + "px";
    cursorEl.style.height = ring + "px";
    cursorEl.style.left = (e.clientX - r.left) + "px";
    cursorEl.style.top = (e.clientY - r.top) + "px";
    cursorEl.style.borderColor = state.tool === "eraser" ? "rgba(38,34,27,.8)" : hexToRgba(state.color, 0.85);

    if (!drawing) return;
    if (state.tool === "line" || state.tool === "rect" || state.tool === "circle") {
      var img = new Image();
      img.onload = function () {
        ctx.save();
        ctx.globalCompositeOperation = "source-over";
        ctx.clearRect(0, 0, W, H);
        ctx.drawImage(img, 0, 0, W, H);
        ctx.restore();
        drawShape(startPt, p);
      };
      img.src = snapshot;
      lastPt = p;
      return;
    }
    if (state.tool === "fill") return;
    var mid = { x: (lastPt.x + p.x) / 2, y: (lastPt.y + p.y) / 2 };
    ctx.save();
    applyCtx(p);
    ctx.beginPath();
    ctx.moveTo(lastMid.x, lastMid.y);
    ctx.quadraticCurveTo(lastPt.x, lastPt.y, mid.x, mid.y);
    ctx.stroke();
    ctx.restore();
    lastPt = p; lastMid = mid;
  });

  function endStroke() {
    if (!drawing) return;
    drawing = false;
    snapshot = null;
    markDrawn();
  }
  canvas.addEventListener("pointerup", endStroke);
  canvas.addEventListener("pointercancel", endStroke);
  canvas.addEventListener("pointerleave", function () { cursorEl.style.display = "none"; });

  /* ---------- undo / redo / clear ---------- */
  function doUndo() {
    if (!undoStack.length) return;
    redoStack.push(canvas.toDataURL("image/png"));
    restore(undoStack.pop(), function () { scheduleAutosave(); });
    refreshUndo();
  }
  function doRedo() {
    if (!redoStack.length) return;
    undoStack.push(canvas.toDataURL("image/png"));
    restore(redoStack.pop(), function () { scheduleAutosave(); });
    refreshUndo();
  }
  $("undoBtn").addEventListener("click", doUndo);
  $("redoBtn").addEventListener("click", doRedo);

  $("clearBtn").addEventListener("click", function () {
    var btn = $("clearBtn");
    if (!clearArmed) {
      clearArmed = true;
      btn.textContent = "Pakka? Phir dabao";
      btn.classList.add("armed");
      clearTimer = setTimeout(function () {
        clearArmed = false; btn.textContent = "Saaf karo"; btn.classList.remove("armed");
      }, 3000);
      return;
    }
    clearTimeout(clearTimer);
    clearArmed = false;
    btn.textContent = "Saaf karo"; btn.classList.remove("armed");
    pushUndo();
    ctx.save();
    ctx.globalCompositeOperation = "source-over";
    ctx.clearRect(0, 0, W, H);
    ctx.restore();
    hint.classList.remove("gone");
    scheduleAutosave();
    toast("Page saaf. Galti lagi toh Undo hai na ↩");
  });

  /* ---------- composite export ---------- */
  function composite(scaleW) {
    var out = document.createElement("canvas");
    out.width = scaleW; out.height = Math.round(scaleW * H / W);
    var o = out.getContext("2d");
    o.fillStyle = PAPER_BG[state.paper] || "#fffaf0";
    o.fillRect(0, 0, out.width, out.height);
    var s = out.width / W;
    if (state.paper === "grid") {
      o.strokeStyle = "#e7ddc4"; o.lineWidth = 1;
      var step = 34 * (out.width / 900);
      o.beginPath();
      for (var gx = step; gx < out.width; gx += step) { o.moveTo(gx, 0); o.lineTo(gx, out.height); }
      for (var gy = step; gy < out.height; gy += step) { o.moveTo(0, gy); o.lineTo(out.width, gy); }
      o.stroke();
    }
    if (state.paper === "dots" || state.paper === "chalk") {
      o.fillStyle = state.paper === "chalk" ? "rgba(255,255,255,.07)" : "#d9c9a3";
      var ds = 26 * (out.width / 900);
      for (var dx = ds / 2; dx < out.width; dx += ds)
        for (var dy = ds / 2; dy < out.height; dy += ds) {
          o.beginPath(); o.arc(dx, dy, Math.max(1, 1.6 * s), 0, Math.PI * 2); o.fill();
        }
    }
    o.drawImage(canvas, 0, 0, out.width, out.height);
    return out;
  }
  $("downloadBtn").addEventListener("click", function () {
    var a = document.createElement("a");
    a.href = composite(1600).toDataURL("image/png");
    a.download = "chitradost-" + new Date().toISOString().slice(0, 10) + ".png";
    document.body.appendChild(a); a.click(); a.remove();
    toast("PNG download ho gaya 🎨");
  });

  /* ---------- gallery ---------- */
  function loadGallery() {
    try { return JSON.parse(localStorage.getItem(LS_GALLERY) || "[]"); }
    catch (e) { return []; }
  }
  function storeGallery(items) {
    try { localStorage.setItem(LS_GALLERY, JSON.stringify(items)); return true; }
    catch (e) { return false; }
  }
  function renderGallery() {
    var items = loadGallery();
    var grid = $("galleryGrid");
    grid.innerHTML = "";
    $("galleryEmpty").style.display = items.length ? "none" : "block";
    items.forEach(function (item, i) {
      var card = document.createElement("div");
      card.className = "gcard";
      card.style.animationDelay = (i * 70) + "ms";
      var when = new Date(item.at).toLocaleDateString("en-IN", { day: "numeric", month: "short" }) +
                 ", " + new Date(item.at).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" });
      card.innerHTML =
        '<img alt="Saved drawing from ' + when + '">' +
        '<div class="gcard-meta"><span>' + when + '</span><span>' + item.strokes + ' strokes</span></div>' +
        '<div class="gcard-actions">' +
          '<button type="button" class="g-load">Page par lao</button>' +
          '<button type="button" class="g-dl">PNG ↓</button>' +
          '<button type="button" class="g-del">Hatao</button>' +
        '</div>';
      card.querySelector("img").src = item.thumb;
      card.querySelector(".g-load").addEventListener("click", function () {
        pushUndo();
        restore(item.full, function () {
          hint.classList.add("gone");
          scheduleAutosave();
          window.scrollTo({ top: 0, behavior: "smooth" });
          toast("Drawing page par aa gayi — aage badhao ✎");
        });
      });
      card.querySelector(".g-dl").addEventListener("click", function () {
        var a = document.createElement("a");
        a.href = item.full;
        a.download = "chitradost-gallery-" + (i + 1) + ".png";
        document.body.appendChild(a); a.click(); a.remove();
      });
      card.querySelector(".g-del").addEventListener("click", function () {
        var items2 = loadGallery();
        items2.splice(i, 1);
        storeGallery(items2);
        renderGallery(); refreshStats();
        toast("Gallery se hata diya.");
      });
      grid.appendChild(card);
    });
  }
  $("saveBtn").addEventListener("click", function () {
    var items = loadGallery();
    if (items.length >= 12) { toast("Gallery full hai (12) — pehle kuch hatao."); return; }
    var item = {
      at: Date.now(),
      strokes: state.strokes,
      thumb: composite(480).toDataURL("image/jpeg", 0.82),
      full: composite(1200).toDataURL("image/png")
    };
    items.unshift(item);
    if (!storeGallery(items)) {
      // storage tight: keep only thumbnail-sized copy
      item.full = composite(800).toDataURL("image/jpeg", 0.88);
      if (!storeGallery(items)) { toast("Storage full hai — PNG download kar lo."); return; }
    }
    renderGallery(); refreshStats();
    toast("Gallery mein save ho gayi 🖼");
  });

  /* ---------- templates ---------- */
  function outline() {
    ctx.save();
    ctx.globalCompositeOperation = "source-over";
    ctx.strokeStyle = state.paper === "chalk" ? "rgba(240,240,230,.85)" : "rgba(70,58,40,.75)";
    ctx.lineWidth = 5;
    ctx.lineCap = "round"; ctx.lineJoin = "round";
  }
  var TEMPLATES = {
    mandala: function () {
      var cx = W / 2, cy = H / 2;
      [70, 130, 200, 275, 345].forEach(function (r) {
        ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.stroke();
      });
      for (var i = 0; i < 12; i++) {
        var a = (i / 12) * Math.PI * 2;
        ctx.beginPath();
        ctx.ellipse(cx + Math.cos(a) * 165, cy + Math.sin(a) * 165, 34, 62, a + Math.PI / 2, 0, Math.PI * 2);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(cx + Math.cos(a + 0.26) * 310, cy + Math.sin(a + 0.26) * 310, 26, 0, Math.PI * 2);
        ctx.stroke();
      }
      for (var j = 0; j < 8; j++) {
        var b = (j / 8) * Math.PI * 2;
        ctx.beginPath();
        ctx.ellipse(cx + Math.cos(b) * 100, cy + Math.sin(b) * 100, 20, 38, b + Math.PI / 2, 0, Math.PI * 2);
        ctx.stroke();
      }
    },
    ghar: function () {
      // sun
      ctx.beginPath(); ctx.arc(985, 165, 72, 0, Math.PI * 2); ctx.stroke();
      for (var i = 0; i < 8; i++) {
        var a = (i / 8) * Math.PI * 2;
        ctx.beginPath();
        ctx.moveTo(985 + Math.cos(a) * 92, 165 + Math.sin(a) * 92);
        ctx.lineTo(985 + Math.cos(a) * 128, 165 + Math.sin(a) * 128);
        ctx.stroke();
      }
      // house
      ctx.strokeRect(360, 430, 420, 320);
      ctx.beginPath(); ctx.moveTo(320, 435); ctx.lineTo(570, 245); ctx.lineTo(820, 435); ctx.closePath(); ctx.stroke();
      ctx.strokeRect(520, 580, 105, 170);
      ctx.beginPath(); ctx.arc(605, 668, 7, 0, Math.PI * 2); ctx.stroke();
      ctx.strokeRect(405, 500, 95, 95); ctx.strokeRect(645, 500, 95, 95);
      ctx.beginPath();
      ctx.moveTo(452, 500); ctx.lineTo(452, 595); ctx.moveTo(405, 548); ctx.lineTo(500, 548);
      ctx.moveTo(692, 500); ctx.lineTo(692, 595); ctx.moveTo(645, 548); ctx.lineTo(740, 548);
      ctx.stroke();
      // tree + ground + clouds
      ctx.beginPath(); ctx.moveTo(185, 750); ctx.lineTo(185, 585); ctx.stroke();
      [0, 1, 2].forEach(function (k) {
        ctx.beginPath(); ctx.arc(185 + (k - 1) * 62, 520 - (k === 1 ? 55 : 0), 72, 0, Math.PI * 2); ctx.stroke();
      });
      ctx.beginPath(); ctx.moveTo(60, 752); ctx.lineTo(1140, 752); ctx.stroke();
      [[250, 150], [520, 110]].forEach(function (c) {
        ctx.beginPath();
        ctx.arc(c[0], c[1], 46, Math.PI * 0.5, Math.PI * 1.5);
        ctx.arc(c[0] + 48, c[1] - 26, 54, Math.PI, Math.PI * 1.95);
        ctx.arc(c[0] + 104, c[1], 42, Math.PI * 1.5, Math.PI * 0.5);
        ctx.closePath(); ctx.stroke();
      });
    },
    phool: function () {
      var cx = W / 2, cy = 350;
      for (var i = 0; i < 8; i++) {
        var a = (i / 8) * Math.PI * 2;
        ctx.beginPath();
        ctx.ellipse(cx + Math.cos(a) * 150, cy + Math.sin(a) * 150, 78, 128, a + Math.PI / 2, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.beginPath(); ctx.arc(cx, cy, 92, 0, Math.PI * 2); ctx.stroke();
      ctx.beginPath(); ctx.arc(cx, cy, 52, 0, Math.PI * 2); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(cx, cy + 240); ctx.quadraticCurveTo(cx - 26, 660, cx, 830); ctx.stroke();
      ctx.beginPath();
      ctx.ellipse(cx - 105, 690, 95, 42, -0.6, 0, Math.PI * 2); ctx.stroke();
      ctx.beginPath();
      ctx.ellipse(cx + 105, 745, 95, 42, 0.6, 0, Math.PI * 2); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(180, 832); ctx.lineTo(1020, 832); ctx.stroke();
    },
    rocket: function () {
      var cx = W / 2;
      ctx.beginPath();
      ctx.moveTo(cx, 90);
      ctx.quadraticCurveTo(cx + 150, 260, cx + 138, 520);
      ctx.lineTo(cx - 138, 520);
      ctx.quadraticCurveTo(cx - 150, 260, cx, 90);
      ctx.stroke();
      ctx.beginPath(); ctx.arc(cx, 330, 72, 0, Math.PI * 2); ctx.stroke();
      ctx.beginPath(); ctx.arc(cx, 330, 46, 0, Math.PI * 2); ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(cx - 138, 440); ctx.quadraticCurveTo(cx - 265, 560, cx - 250, 690); ctx.lineTo(cx - 120, 620);
      ctx.moveTo(cx + 138, 440); ctx.quadraticCurveTo(cx + 265, 560, cx + 250, 690); ctx.lineTo(cx + 120, 620);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(cx - 82, 540); ctx.quadraticCurveTo(cx, 760, cx + 82, 540);
      ctx.quadraticCurveTo(cx, 640, cx - 82, 540);
      ctx.stroke();
      [[230, 180], [955, 240], [300, 620], [920, 600], [180, 420], [1010, 440]].forEach(function (s) {
        ctx.beginPath();
        ctx.moveTo(s[0], s[1] - 30); ctx.lineTo(s[0] + 9, s[1] - 9); ctx.lineTo(s[0] + 30, s[1]);
        ctx.lineTo(s[0] + 9, s[1] + 9); ctx.lineTo(s[0], s[1] + 30); ctx.lineTo(s[0] - 9, s[1] + 9);
        ctx.lineTo(s[0] - 30, s[1]); ctx.lineTo(s[0] - 9, s[1] - 9); ctx.closePath(); ctx.stroke();
      });
      ctx.beginPath(); ctx.arc(955, 130, 52, 0, Math.PI * 2); ctx.stroke();
    }
  };
  document.querySelectorAll("[data-template]").forEach(function (btn) {
    btn.addEventListener("click", function () {
      pushUndo();
      ctx.save();
      ctx.globalCompositeOperation = "source-over";
      ctx.clearRect(0, 0, W, H);
      ctx.restore();
      outline();
      TEMPLATES[btn.dataset.template]();
      ctx.restore();
      hint.classList.add("gone");
      scheduleAutosave();
      toast("Template ready — ab rang bharo! Pasand na aaye toh Undo ↩");
      window.scrollTo({ top: 0, behavior: "smooth" });
    });
  });

  /* ---------- keyboard ---------- */
  document.addEventListener("keydown", function (e) {
    var tag = (e.target.tagName || "").toLowerCase();
    if (tag === "input" || tag === "textarea") return;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") { e.preventDefault(); e.shiftKey ? doRedo() : doUndo(); return; }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "y") { e.preventDefault(); doRedo(); return; }
    var map = { b: "pen", m: "marker", e: "eraser", l: "line", r: "rect", o: "circle", f: "fill" };
    var k = e.key.toLowerCase();
    if (map[k]) setTool(map[k]);
    else if (e.key === "[") { state.size = Math.max(2, state.size - 2); refreshBrushUI(); }
    else if (e.key === "]") { state.size = Math.min(64, state.size + 2); refreshBrushUI(); }
  });

  /* ---------- reveal on scroll ---------- */
  var reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var items = document.querySelectorAll(".reveal");
  if (reduced || !("IntersectionObserver" in window)) {
    items.forEach(function (el) { el.classList.add("in"); });
  } else {
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry, i) {
        if (!entry.isIntersecting) return;
        entry.target.style.transitionDelay = (i * 90) + "ms";
        entry.target.classList.add("in");
        io.unobserve(entry.target);
      });
    }, { threshold: 0.08 });
    items.forEach(function (el) { io.observe(el); });
  }

  /* ---------- init / restore ---------- */
  refreshBrushUI();
  refreshUndo();
  renderGallery();
  try {
    var meta = JSON.parse(localStorage.getItem(LS_META) || "null");
    if (meta) {
      state.strokes = meta.strokes || 0;
      state.colorsUsed = meta.colorsUsed || {};
      if (meta.size) { state.size = meta.size; refreshBrushUI(); }
      if (meta.paper && PAPER_BG[meta.paper]) setPaper(meta.paper);
      if (meta.color) setColor(meta.color, false);
    }
    var saved = localStorage.getItem(LS_DRAW);
    if (saved) {
      restore(saved, function () {
        if (state.strokes > 0) hint.classList.add("gone");
      });
    }
  } catch (e) { /* fresh start */ }
  refreshStats();
})();
