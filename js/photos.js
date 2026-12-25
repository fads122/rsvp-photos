(() => {
  "use strict";

  const $ = (id) => document.getElementById(id);
  const ID_KEY = "reden-guest-photo-id";
  const NAME_KEY = "reden-guest-photo-name";
  const SENT_KEY = "reden-guest-photo-sent";
  const FILTER_KEY = "reden-guest-photo-filter";

  const FILTERS = {
    original: { css: "none", vignette: false },
    vintage: { css: "sepia(0.48) contrast(0.92) brightness(1.04) saturate(0.82)", vignette: true },
    warm: { css: "sepia(0.28) saturate(1.28) contrast(1.06) brightness(1.03) hue-rotate(-8deg)", vignette: false },
    mono: { css: "grayscale(1) contrast(1.08) brightness(1.02)", vignette: false },
    fade: { css: "contrast(0.84) brightness(1.08) saturate(0.72)", vignette: false }
  };

  const nameStep = $("name-step");
  const cameraStep = $("camera-step");
  const video = $("camera");
  const preview = $("preview");
  const stage = $("stage");
  const stageEmpty = $("stage-empty");

  let stream = null;
  let facing = "environment";
  let pending = null; // { canvas, width, height }
  let guestId = "";
  let guestName = "";
  let filterName = "original";
  let mode = "idle";

  if (PHOTO_STORE.isDemo) $("demo-banner").hidden = false;

  function readStore(key) {
    try { return localStorage.getItem(key) || ""; } catch { return ""; }
  }
  function writeStore(key, value) {
    try { localStorage.setItem(key, value); } catch {}
  }

  function newGuestId() {
    if (crypto.randomUUID) return crypto.randomUUID().replace(/-/g, "");
    const bytes = new Uint8Array(16);
    crypto.getRandomValues(bytes);
    return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  }

  function ensureGuestId() {
    let id = readStore(ID_KEY);
    if (!/^[A-Za-z0-9_-]{8,80}$/.test(id)) {
      id = newGuestId();
      writeStore(ID_KEY, id);
    }
    return id;
  }

  function setFilter(name) {
    if (!FILTERS[name]) name = "original";
    filterName = name;
    writeStore(FILTER_KEY, name);
    stage.dataset.filter = name;
    const showVignette = FILTERS[name].vignette && mode === "live";
    $("vignette").hidden = !showVignette;
    document.querySelectorAll(".gp-filter").forEach((btn) => {
      const on = btn.dataset.filter === name;
      btn.classList.toggle("active", on);
      btn.setAttribute("aria-checked", on ? "true" : "false");
    });
    if (mode === "review" && pending) renderReview();
  }

  function showName() {
    stopCamera();
    pending = null;
    nameStep.hidden = false;
    cameraStep.hidden = true;
    $("guest-name").value = guestName || readStore(NAME_KEY);
    $("guest-name").focus();
  }

  function showCamera() {
    nameStep.hidden = true;
    cameraStep.hidden = false;
    $("who-name").textContent = guestName;
    setMode("idle");
    renderSent();
  }

  function setMode(next) {
    mode = next;
    $("actions-idle").hidden = next !== "idle";
    $("actions-live").hidden = next !== "live";
    $("actions-review").hidden = next !== "review";
    video.hidden = next !== "live";
    preview.hidden = next !== "review";
    stageEmpty.hidden = next !== "idle";
    $("vignette").hidden = !(FILTERS[filterName].vignette && next === "live");
  }

  function stopCamera() {
    if (stream) {
      stream.getTracks().forEach((t) => t.stop());
      stream = null;
    }
    video.srcObject = null;
  }

  async function startCamera() {
    $("camera-error").textContent = "";
    $("status").textContent = "";
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      $("camera-error").textContent = "This browser can't open the live camera. Use Choose a photo instead.";
      return;
    }
    stopCamera();
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: { ideal: facing }, width: { ideal: 1920 }, height: { ideal: 1440 } }
      });
      video.srcObject = stream;
      await video.play().catch(() => {});
      pending = null;
      setMode("live");
    } catch (err) {
      stopCamera();
      setMode("idle");
      $("camera-error").textContent = "The camera couldn't be opened. Allow camera access, or use Choose a photo.";
    }
  }

  function loadImage(src) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error("decode"));
      img.src = src;
    });
  }

  function drawSource(source, sourceWidth, sourceHeight, maxSide) {
    const scale = Math.min(1, maxSide / Math.max(sourceWidth, sourceHeight));
    const width = Math.max(1, Math.round(sourceWidth * scale));
    const height = Math.max(1, Math.round(sourceHeight * scale));
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(source, 0, 0, width, height);
    return canvas;
  }

  function clamp(v) { return v < 0 ? 0 : v > 255 ? 255 : v; }

  function applyPixelFallback(ctx, name) {
    if (name === "original") return;
    const img = ctx.getImageData(0, 0, ctx.canvas.width, ctx.canvas.height);
    const d = img.data;
    for (let i = 0; i < d.length; i += 4) {
      let r = d[i], g = d[i + 1], b = d[i + 2];
      if (name === "mono") {
        const y = 0.2126 * r + 0.7152 * g + 0.0722 * b;
        r = g = b = y;
        r = (r - 128) * 1.08 + 128;
        g = (g - 128) * 1.08 + 128;
        b = (b - 128) * 1.08 + 128;
        r *= 1.02; g *= 1.02; b *= 1.02;
      } else if (name === "vintage") {
        const sr = 0.393 * r + 0.769 * g + 0.189 * b;
        const sg = 0.349 * r + 0.686 * g + 0.168 * b;
        const sb = 0.272 * r + 0.534 * g + 0.131 * b;
        r = r + (sr - r) * 0.48;
        g = g + (sg - g) * 0.48;
        b = b + (sb - b) * 0.48;
        const avg = (r + g + b) / 3;
        r = avg + (r - avg) * 0.82;
        g = avg + (g - avg) * 0.82;
        b = avg + (b - avg) * 0.82;
        r = (r - 128) * 0.92 + 128;
        g = (g - 128) * 0.92 + 128;
        b = (b - 128) * 0.92 + 128;
        r *= 1.04; g *= 1.04; b *= 1.04;
      } else if (name === "warm") {
        const sr = 0.393 * r + 0.769 * g + 0.189 * b;
        const sg = 0.349 * r + 0.686 * g + 0.168 * b;
        const sb = 0.272 * r + 0.534 * g + 0.131 * b;
        r = r + (sr - r) * 0.28;
        g = g + (sg - g) * 0.28;
        b = b + (sb - b) * 0.28;
        const avg = (r + g + b) / 3;
        r = avg + (r - avg) * 1.28;
        g = avg + (g - avg) * 1.28;
        b = avg + (b - avg) * 1.28;
        r = (r - 128) * 1.06 + 128;
        g = (g - 128) * 1.06 + 128;
        b = (b - 128) * 1.06 + 128;
        r = r * 1.06 * 1.03;
        g = g * 1.01 * 1.03;
        b = b * 0.9 * 1.03;
      } else if (name === "fade") {
        const avg = (r + g + b) / 3;
        r = avg + (r - avg) * 0.72;
        g = avg + (g - avg) * 0.72;
        b = avg + (b - avg) * 0.72;
        r = (r - 128) * 0.84 + 128;
        g = (g - 128) * 0.84 + 128;
        b = (b - 128) * 0.84 + 128;
        r = r * 1.08 + 12;
        g = g * 1.08 + 12;
        b = b * 1.08 + 12;
      }
      d[i] = clamp(r);
      d[i + 1] = clamp(g);
      d[i + 2] = clamp(b);
    }
    ctx.putImageData(img, 0, 0);
  }

  function addVignette(ctx) {
    const { width, height } = ctx.canvas;
    const g = ctx.createRadialGradient(
      width / 2, height / 2, Math.min(width, height) * 0.28,
      width / 2, height / 2, Math.max(width, height) * 0.72
    );
    g.addColorStop(0, "rgba(48, 28, 12, 0)");
    g.addColorStop(1, "rgba(48, 28, 12, 0.42)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, width, height);
  }

  function filteredCanvas(sourceCanvas, name) {
    const canvas = document.createElement("canvas");
    canvas.width = sourceCanvas.width;
    canvas.height = sourceCanvas.height;
    const ctx = canvas.getContext("2d");
    const spec = FILTERS[name] || FILTERS.original;
    const canCss = typeof ctx.filter === "string";
    if (canCss && spec.css !== "none") ctx.filter = spec.css;
    ctx.drawImage(sourceCanvas, 0, 0);
    ctx.filter = "none";
    if (!canCss) applyPixelFallback(ctx, name);
    if (spec.vignette) addVignette(ctx);
    return canvas;
  }

  async function encodeCanvas(sourceCanvas) {
    let canvas = sourceCanvas;
    let quality = 0.82;
    let last = null;
    for (let i = 0; i < 9; i++) {
      const dataUrl = canvas.toDataURL("image/jpeg", quality);
      last = { dataUrl, width: canvas.width, height: canvas.height };
      if (dataUrl.length <= PHOTO_STORE.MAX_IMAGE_CHARS) return last;
      if (quality > 0.52) quality -= 0.1;
      else {
        const next = document.createElement("canvas");
        next.width = Math.max(1, Math.round(canvas.width * 0.78));
        next.height = Math.max(1, Math.round(canvas.height * 0.78));
        next.getContext("2d").drawImage(canvas, 0, 0, next.width, next.height);
        canvas = next;
      }
    }
    if (last && last.dataUrl.length <= PHOTO_STORE.MAX_IMAGE_CHARS) return last;
    throw new Error("too-large");
  }

  async function filteredPhoto() {
    if (!pending) throw new Error("no-photo");
    return encodeCanvas(filteredCanvas(pending.canvas, filterName));
  }

  async function renderReview() {
    const photo = await filteredPhoto();
    preview.src = photo.dataUrl;
    preview.dataset.filter = filterName;
  }

  function captureCanvas(source, width, height) {
    return drawSource(source, width, height, 1600);
  }

  async function compressVideoFrame() {
    const w = video.videoWidth;
    const h = video.videoHeight;
    if (!w || !h) throw new Error("no-frame");
    return { canvas: captureCanvas(video, w, h), width: w, height: h };
  }

  async function compressFile(file) {
    if (window.createImageBitmap) {
      try {
        const bitmap = await createImageBitmap(file);
        const canvas = captureCanvas(bitmap, bitmap.width, bitmap.height);
        if (bitmap.close) bitmap.close();
        return { canvas, width: canvas.width, height: canvas.height };
      } catch {}
    }
    const url = URL.createObjectURL(file);
    try {
      const img = await loadImage(url);
      const canvas = captureCanvas(img, img.naturalWidth, img.naturalHeight);
      return { canvas, width: canvas.width, height: canvas.height };
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  async function showReview(photo) {
    pending = photo;
    stopCamera();
    setMode("review");
    await renderReview();
    $("status").textContent = "Check the photo, then send it or retake it.";
    $("camera-error").textContent = "";
  }

  function sentList() {
    try {
      const all = JSON.parse(localStorage.getItem(SENT_KEY) || "{}");
      return Array.isArray(all[guestId]) ? all[guestId] : [];
    } catch { return []; }
  }

  function rememberSent(thumb) {
    try {
      const all = JSON.parse(localStorage.getItem(SENT_KEY) || "{}");
      const list = Array.isArray(all[guestId]) ? all[guestId] : [];
      list.unshift(thumb);
      all[guestId] = list.slice(0, 24);
      localStorage.setItem(SENT_KEY, JSON.stringify(all));
    } catch {}
  }

  function renderSent() {
    const list = sentList();
    $("sent-wrap").hidden = list.length === 0;
    const frag = document.createDocumentFragment();
    for (const src of list) {
      const img = document.createElement("img");
      img.src = src;
      img.alt = "Photo you sent";
      frag.appendChild(img);
    }
    $("sent-strip").replaceChildren(frag);
  }

  async function makeThumb(dataUrl) {
    const img = await loadImage(dataUrl);
    const size = 240;
    const scale = Math.min(1, size / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
    canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/jpeg", 0.7);
  }

  document.querySelectorAll(".gp-filter").forEach((btn) => {
    btn.addEventListener("click", () => setFilter(btn.dataset.filter));
  });

  $("name-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const name = PHOTO_STORE.cleanName($("guest-name").value);
    if (!name) {
      $("name-error").textContent = "Please enter your name.";
      return;
    }
    $("name-error").textContent = "";
    guestName = name;
    guestId = ensureGuestId();
    writeStore(NAME_KEY, guestName);
    showCamera();
  });

  $("change-name").addEventListener("click", () => showName());
  $("open-camera").addEventListener("click", () => startCamera());

  $("flip-camera").addEventListener("click", async () => {
    facing = facing === "environment" ? "user" : "environment";
    await startCamera();
  });

  $("shutter").addEventListener("click", async () => {
    $("camera-error").textContent = "";
    try {
      const photo = await compressVideoFrame();
      await showReview(photo);
    } catch {
      $("camera-error").textContent = "Couldn't capture that photo. Please try again.";
    }
  });

  $("file-input").addEventListener("change", async (e) => {
    const file = e.target.files && e.target.files[0];
    e.target.value = "";
    if (!file) return;
    $("camera-error").textContent = "";
    $("status").textContent = "Preparing photo…";
    try {
      const photo = await compressFile(file);
      await showReview(photo);
    } catch {
      $("status").textContent = "";
      $("camera-error").textContent = "That photo couldn't be read. Try the camera, or choose a JPEG or PNG.";
    }
  });

  $("retake").addEventListener("click", () => {
    pending = null;
    preview.removeAttribute("src");
    $("status").textContent = "";
    startCamera();
  });

  $("send-photo").addEventListener("click", async () => {
    if (!pending) return;
    const btn = $("send-photo");
    btn.disabled = true;
    btn.textContent = "Sending…";
    $("camera-error").textContent = "";
    $("status").textContent = "";
    try {
      if (navigator.onLine === false) throw new PHOTO_STORE.OfflineError("offline");
      const photo = await filteredPhoto();
      await PHOTO_STORE.sendPhoto({
        guestId,
        name: guestName,
        image: photo.dataUrl,
        width: photo.width,
        height: photo.height
      });
      const thumb = await makeThumb(photo.dataUrl).catch(() => photo.dataUrl);
      rememberSent(thumb);
      pending = null;
      renderSent();
      setMode("idle");
      $("status").textContent = "Sent. Thank you!";
    } catch (err) {
      const offline = err instanceof PHOTO_STORE.OfflineError || navigator.onLine === false;
      $("camera-error").textContent = offline
        ? "No connection. Connect to Wi-Fi or a hotspot, then send again."
        : "Couldn't send that photo. Please try again.";
    } finally {
      btn.disabled = false;
      btn.textContent = "Send photo";
    }
  });

  const savedFilter = readStore(FILTER_KEY);
  setFilter(FILTERS[savedFilter] ? savedFilter : "original");

  guestId = ensureGuestId();
  guestName = PHOTO_STORE.cleanName(readStore(NAME_KEY));
  if (guestName) showCamera();
  else showName();
})();
