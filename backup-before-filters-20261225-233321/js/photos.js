(() => {
  "use strict";

  const $ = (id) => document.getElementById(id);
  const ID_KEY = "reden-guest-photo-id";
  const NAME_KEY = "reden-guest-photo-name";
  const SENT_KEY = "reden-guest-photo-sent";

  const nameStep = $("name-step");
  const cameraStep = $("camera-step");
  const video = $("camera");
  const preview = $("preview");
  const stageEmpty = $("stage-empty");

  let stream = null;
  let facing = "environment";
  let pending = null; // { dataUrl, width, height }
  let guestId = "";
  let guestName = "";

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

  function setMode(mode) {
    $("actions-idle").hidden = mode !== "idle";
    $("actions-live").hidden = mode !== "live";
    $("actions-review").hidden = mode !== "review";
    video.hidden = mode !== "live";
    preview.hidden = mode !== "review";
    stageEmpty.hidden = mode !== "idle";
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

  async function compressSource(source, sourceWidth, sourceHeight) {
    let maxSide = 1600;
    let quality = 0.82;
    let last = null;
    for (let i = 0; i < 9; i++) {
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
      const dataUrl = canvas.toDataURL("image/jpeg", quality);
      last = { dataUrl, width, height };
      if (dataUrl.length <= PHOTO_STORE.MAX_IMAGE_CHARS) return last;
      if (quality > 0.52) quality -= 0.1;
      else maxSide = Math.round(maxSide * 0.78);
    }
    if (last && last.dataUrl.length <= PHOTO_STORE.MAX_IMAGE_CHARS) return last;
    throw new Error("too-large");
  }

  async function compressVideoFrame() {
    const w = video.videoWidth;
    const h = video.videoHeight;
    if (!w || !h) throw new Error("no-frame");
    return compressSource(video, w, h);
  }

  async function compressFile(file) {
    if (window.createImageBitmap) {
      try {
        const bitmap = await createImageBitmap(file);
        const result = await compressSource(bitmap, bitmap.width, bitmap.height);
        if (bitmap.close) bitmap.close();
        return result;
      } catch {}
    }
    const url = URL.createObjectURL(file);
    try {
      const img = await loadImage(url);
      return await compressSource(img, img.naturalWidth, img.naturalHeight);
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  function showReview(photo) {
    pending = photo;
    stopCamera();
    preview.src = photo.dataUrl;
    setMode("review");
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
      showReview(photo);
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
      showReview(photo);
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
      await PHOTO_STORE.sendPhoto({
        guestId,
        name: guestName,
        image: pending.dataUrl,
        width: pending.width,
        height: pending.height
      });
      const thumb = await makeThumb(pending.dataUrl).catch(() => pending.dataUrl);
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

  guestId = ensureGuestId();
  guestName = PHOTO_STORE.cleanName(readStore(NAME_KEY));
  if (guestName) showCamera();
  else showName();
})();
