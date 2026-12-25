(() => {
  "use strict";

  const $ = (id) => document.getElementById(id);
  const PLACEHOLDER = "https://YOUR-SITE.vercel.app/photos.html";
  const QR_KEY = "reden-guest-photo-qr-url";

  let folders = [];
  let openGuest = null;
  let album = [];
  let lightboxPhoto = null;
  let loaded = false;

  function demoQuery() {
    return PHOTO_STORE.isDemo ? "?demo=1" : "";
  }


  function formatWhen(iso) {
    const d = new Date(iso);
    return isNaN(d) ? "" : d.toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  }

  async function loadFolders() {
    $("photos-error").textContent = "";
    try {
      folders = await PHOTO_STORE.listFolders();
      loaded = true;
      renderFolders();
      if (openGuest) await openFolder(openGuest, true);
    } catch (err) {
      $("photos-error").textContent = err instanceof PHOTO_STORE.AuthError
        ? "Please log in again to see guest photos."
        : "Couldn't load guest photos. If this is the live site, the photo rules may not be published yet.";
    }
  }

  function renderFolders() {
    $("folder-view").hidden = false;
    $("album-view").hidden = true;
    openGuest = null;
    const frag = document.createDocumentFragment();
    for (const f of folders) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "folder-card";
      btn.setAttribute("aria-label", "Open photos from " + f.name);
      const img = document.createElement("img");
      img.className = "folder-cover";
      img.alt = "";
      if (f.cover) img.src = f.cover;
      const meta = document.createElement("div");
      meta.className = "folder-meta";
      const name = document.createElement("strong");
      name.textContent = f.name || "Guest";
      const count = document.createElement("span");
      const n = f.photoCount || 0;
      count.textContent = n + (n === 1 ? " photo" : " photos");
      const when = document.createElement("span");
      when.textContent = f.updatedAt ? "Updated " + formatWhen(f.updatedAt) : "";
      meta.append(name, count, when);
      btn.append(img, meta);
      btn.addEventListener("click", () => openFolder(f.guestId));
      frag.appendChild(btn);
    }
    $("folder-grid").replaceChildren(frag);
    $("folders-empty").hidden = folders.length > 0;
  }

  async function openFolder(guestId, quiet) {
    $("photos-error").textContent = "";
    try {
      album = await PHOTO_STORE.listPhotos(guestId);
      openGuest = guestId;
      const folder = folders.find((f) => f.guestId === guestId);
      $("album-title").textContent = (folder && folder.name) || (album[0] && album[0].guestName) || "Guest";
      $("folder-view").hidden = true;
      $("album-view").hidden = false;
      renderAlbum();
    } catch (err) {
      if (!quiet) $("photos-error").textContent = "Couldn't open that folder.";
    }
  }

  function renderAlbum() {
    const frag = document.createDocumentFragment();
    for (const p of album) {
      const card = document.createElement("article");
      card.className = "album-card";
      const img = document.createElement("img");
      img.src = p.image;
      img.alt = "Photo from " + ($("album-title").textContent || "guest");
      img.addEventListener("click", () => showLightbox(p));
      const meta = document.createElement("div");
      meta.className = "album-meta";
      const when = document.createElement("span");
      when.textContent = formatWhen(p.createdAt);
      meta.appendChild(when);
      const actions = document.createElement("div");
      actions.className = "album-actions";
      const view = document.createElement("button");
      view.type = "button";
      view.textContent = "View";
      view.addEventListener("click", () => showLightbox(p));
      const dl = document.createElement("a");
      dl.href = p.image;
      dl.download = downloadName(p);
      dl.textContent = "Download";
      const del = document.createElement("button");
      del.type = "button";
      del.textContent = "Delete";
      del.addEventListener("click", () => removePhoto(p));
      actions.append(view, dl, del);
      card.append(img, meta, actions);
      frag.appendChild(card);
    }
    $("album-grid").replaceChildren(frag);
    $("album-empty").hidden = album.length > 0;
  }

  function downloadName(p) {
    const who = ($("album-title").textContent || "guest").replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "") || "guest";
    return who + "-" + (p.id || "photo") + ".jpg";
  }

  function showLightbox(p) {
    lightboxPhoto = p;
    $("lightbox-image").src = p.image;
    $("lightbox-download").href = p.image;
    $("lightbox-download").download = downloadName(p);
    $("photo-lightbox").hidden = false;
  }

  function closeLightbox() {
    $("photo-lightbox").hidden = true;
    lightboxPhoto = null;
    $("lightbox-image").removeAttribute("src");
  }

  async function removePhoto(p) {
    if (!confirm("Delete this photo? This can't be undone.")) return;
    try {
      await PHOTO_STORE.deletePhoto(p.guestId, p.id);
      album = album.filter((x) => x.id !== p.id);
      if (lightboxPhoto && lightboxPhoto.id === p.id) closeLightbox();
      renderAlbum();
      const folder = folders.find((f) => f.guestId === p.guestId);
      if (folder) {
        folder.photoCount = album.length;
        folder.cover = album[0] ? album[0].image : "";
      }
    } catch (err) {
      alert("Couldn't delete that photo.");
    }
  }

  $("album-back").addEventListener("click", () => {
    openGuest = null;
    renderFolders();
  });
  $("photos-refresh").addEventListener("click", () => loadFolders());
  $("lightbox-close").addEventListener("click", closeLightbox);
  $("lightbox-delete").addEventListener("click", () => { if (lightboxPhoto) removePhoto(lightboxPhoto); });
  $("photo-lightbox").addEventListener("click", (e) => { if (e.target === $("photo-lightbox")) closeLightbox(); });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !$("photo-lightbox").hidden) closeLightbox(); });

  /* ---------- QR ---------- */
  function savedUrl() {
    try { return localStorage.getItem(QR_KEY) || ""; } catch { return ""; }
  }
  function storeUrl(url) {
    try { localStorage.setItem(QR_KEY, url); } catch {}
  }
  function isPlaceholder(url) {
    return !url || url === PLACEHOLDER || /YOUR-SITE/i.test(url);
  }
  function normalizeUrl(raw) {
    const value = String(raw || "").trim();
    if (!value) return "";
    try {
      const u = new URL(value);
      if (u.protocol !== "http:" && u.protocol !== "https:") return "";
      return u.toString();
    } catch { return ""; }
  }

  function drawQr(text) {
    const canvas = $("qr-canvas");
    const ctx = canvas.getContext("2d");
    const qr = qrcode(0, "M");
    qr.addData(text);
    qr.make();
    const count = qr.getModuleCount();
    const quiet = 4;
    const size = 560;
    canvas.width = size;
    canvas.height = size;
    const cell = size / (count + quiet * 2);
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, size, size);
    ctx.fillStyle = "#13244f";
    for (let r = 0; r < count; r++) {
      for (let c = 0; c < count; c++) {
        if (qr.isDark(r, c)) ctx.fillRect((c + quiet) * cell, (r + quiet) * cell, Math.ceil(cell), Math.ceil(cell));
      }
    }
    $("qr-caption").textContent = text;
  }

  function applyQr(url, persist) {
    const chosen = url || PLACEHOLDER;
    $("qr-url").value = chosen;
    drawQr(chosen);
    const placeholder = isPlaceholder(chosen);
    $("qr-flag").textContent = placeholder
      ? "Placeholder address — replace it with the real site address before printing."
      : "This QR opens the address above.";
    $("qr-flag").classList.toggle("ok", !placeholder);
    if (persist && !placeholder) storeUrl(chosen);
  }

  $("qr-apply").addEventListener("click", () => {
    const url = normalizeUrl($("qr-url").value);
    if (!url) {
      $("qr-flag").textContent = "Enter a full address starting with https://";
      $("qr-flag").classList.remove("ok");
      return;
    }
    applyQr(url, true);
  });

  $("qr-download").addEventListener("click", () => {
    const a = document.createElement("a");
    a.href = $("qr-canvas").toDataURL("image/png");
    a.download = "reden-josefa-guest-photos-qr.png";
    a.click();
  });

  const open = $("qr-open");
  open.href = "photos.html" + demoQuery();

  const initial = savedUrl() || PLACEHOLDER;
  applyQr(initial, false);

  const dash = $("dash");
  const observer = new MutationObserver(() => {
    if (!dash.hidden && !$("photos-panel").hidden) loadFolders();
  });
  observer.observe(dash, { attributes: true, attributeFilter: ["hidden"] });
})();
