/* ==========================================================
   Guest photo storage — Reden & Josefa reception
   - Live mode: Firestore (compressed JPEG stored in the document)
   - Demo mode (?demo=1, or when Firebase is not configured):
     IndexedDB in this browser only. Nothing is sent to Firebase.

   Folders are keyed by the id saved on the guest's phone, not by name,
   so two guests with the same name stay in separate folders.
   ========================================================== */
function createPhotoStore(config, importModule) {
  const fb = config.FIREBASE || {};
  const forcedDemo = (() => {
    try { return new URLSearchParams(location.search).get("demo") === "1"; }
    catch { return false; }
  })();
  const isDemo = forcedDemo || !fb.apiKey || !fb.projectId;
  const CDN = "https://www.gstatic.com/firebasejs/10.12.2/";

  // Stay well under Firestore's 1 MiB document limit, including base64 overhead.
  const MAX_IMAGE_CHARS = 700000;
  const GUEST_ID = /^[A-Za-z0-9_-]{8,80}$/;

  class AuthError extends Error {}
  class OfflineError extends Error {}

  let sdkPromise = null;
  function sdk() {
    if (!sdkPromise) {
      sdkPromise = Promise.all([
        importModule(CDN + "firebase-app.js"),
        importModule(CDN + "firebase-auth.js"),
        importModule(CDN + "firebase-firestore.js")
      ]).then(([appMod, authMod, fsMod]) => {
        let app;
        try {
          app = appMod.getApps().length ? appMod.getApp() : appMod.initializeApp(fb);
        } catch (e) {
          app = appMod.getApp();
        }
        return { a: authMod, fs: fsMod, auth: authMod.getAuth(app), db: fsMod.getFirestore(app) };
      });
      sdkPromise.catch(() => { sdkPromise = null; });
    }
    return sdkPromise;
  }

  const isPermission = (e) => e && (e.code === "permission-denied" || e.code === "unauthenticated");
  const isOffline = (e) => {
    if (typeof navigator !== "undefined" && navigator.onLine === false) return true;
    const code = (e && e.code) || "";
    return code === "unavailable" || code === "deadline-exceeded" || /offline|network|failed to fetch/i.test(String(e && e.message || ""));
  };

  function cleanName(name) {
    return String(name || "").replace(/\s+/g, " ").trim().slice(0, 80);
  }

  function assertGuest(guestId, name) {
    if (!GUEST_ID.test(guestId)) throw new Error("Bad guest id");
    const n = cleanName(name);
    if (!n) throw new Error("Name required");
    return n;
  }

  function assertImage(image) {
    if (typeof image !== "string" || !image.startsWith("data:image/jpeg;base64,")) {
      throw new Error("Photo must be a JPEG");
    }
    if (image.length > MAX_IMAGE_CHARS) throw new Error("Photo is too large");
  }

  /* ---------- IndexedDB demo ---------- */
  const DB_NAME = "reden-guest-photos-demo";
  function openDemo() {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains("folders")) db.createObjectStore("folders", { keyPath: "guestId" });
        if (!db.objectStoreNames.contains("photos")) {
          const photos = db.createObjectStore("photos", { keyPath: "id" });
          photos.createIndex("guestId", "guestId", { unique: false });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  function txDone(tx) {
    return new Promise((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  }

  function reqValue(req) {
    return new Promise((resolve, reject) => {
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  async function demoSaveFolder(guestId, name) {
    const db = await openDemo();
    const tx = db.transaction("folders", "readwrite");
    const store = tx.objectStore("folders");
    const existing = await reqValue(store.get(guestId));
    const now = new Date().toISOString();
    store.put({
      guestId,
      name,
      createdAt: existing && existing.createdAt ? existing.createdAt : now,
      updatedAt: now
    });
    await txDone(tx);
    db.close();
  }

  async function demoAddPhoto(photo) {
    const db = await openDemo();
    const tx = db.transaction("photos", "readwrite");
    tx.objectStore("photos").put(photo);
    await txDone(tx);
    db.close();
  }

  async function demoListFolders() {
    const db = await openDemo();
    const tx = db.transaction(["folders", "photos"], "readonly");
    const folders = await reqValue(tx.objectStore("folders").getAll());
    const photos = await reqValue(tx.objectStore("photos").getAll());
    await txDone(tx);
    db.close();
    const counts = {};
    const covers = {};
    for (const p of photos) {
      counts[p.guestId] = (counts[p.guestId] || 0) + 1;
      if (!covers[p.guestId] || p.createdAt > covers[p.guestId].createdAt) covers[p.guestId] = p;
    }
    return folders
      .map((f) => ({
        guestId: f.guestId,
        name: f.name,
        createdAt: f.createdAt,
        updatedAt: f.updatedAt,
        photoCount: counts[f.guestId] || 0,
        cover: covers[f.guestId] ? covers[f.guestId].image : ""
      }))
      .sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
  }

  async function demoListPhotos(guestId) {
    const db = await openDemo();
    const tx = db.transaction("photos", "readonly");
    const photos = await reqValue(tx.objectStore("photos").index("guestId").getAll(guestId));
    await txDone(tx);
    db.close();
    return photos.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  }

  async function demoDeletePhoto(guestId, photoId) {
    const db = await openDemo();
    const tx = db.transaction("photos", "readwrite");
    tx.objectStore("photos").delete(photoId);
    await txDone(tx);
    db.close();
  }

  /* ---------- Firestore ---------- */
  function ts(value) {
    if (value && value.toDate) return value.toDate().toISOString();
    return typeof value === "string" ? value : "";
  }

  async function liveEnsureFolder(guestId, name) {
    const { fs, db } = await sdk();
    const ref = fs.doc(db, "guestFolders", guestId);
    try {
      await fs.updateDoc(ref, { name, updatedAt: fs.serverTimestamp() });
      return;
    } catch (e) {
      if (isOffline(e)) throw new OfflineError("offline");
      // Missing folder, or rules hide the difference. Try to create it.
    }
    try {
      await fs.setDoc(ref, {
        name,
        createdAt: fs.serverTimestamp(),
        updatedAt: fs.serverTimestamp()
      });
    } catch (e) {
      if (isOffline(e)) throw new OfflineError("offline");
      // Another photo may have created it first.
      try {
        await fs.updateDoc(ref, { name, updatedAt: fs.serverTimestamp() });
      } catch (e2) {
        if (isOffline(e2)) throw new OfflineError("offline");
        if (isPermission(e2)) throw new AuthError("NotAllowed");
        throw e2;
      }
    }
  }

  async function liveAddPhoto(guestId, name, image, width, height) {
    const { fs, db } = await sdk();
    try {
      const ref = await fs.addDoc(fs.collection(db, "guestFolders", guestId, "photos"), {
        guestId,
        guestName: name,
        image,
        width,
        height,
        createdAt: fs.serverTimestamp()
      });
      return ref.id;
    } catch (e) {
      if (isOffline(e)) throw new OfflineError("offline");
      if (isPermission(e)) throw new AuthError("NotAllowed");
      throw e;
    }
  }

  async function requireAdmin() {
    const { a, auth } = await sdk();
    const user = auth.currentUser || await new Promise((resolve) => {
      const stop = a.onAuthStateChanged(auth, (u) => { stop(); resolve(u); });
    });
    if (!user) throw new AuthError("Unauthorized");
  }

  return {
    isDemo,
    AuthError,
    OfflineError,
    MAX_IMAGE_CHARS,
    cleanName,

    /** Guest sends one compressed photo into the folder for this phone. */
    async sendPhoto({ guestId, name, image, width, height }) {
      const n = assertGuest(guestId, name);
      assertImage(image);
      const w = Math.max(1, Math.round(Number(width) || 1));
      const h = Math.max(1, Math.round(Number(height) || 1));
      if (typeof navigator !== "undefined" && navigator.onLine === false) {
        throw new OfflineError("offline");
      }
      if (isDemo) {
        await demoSaveFolder(guestId, n);
        const id = "p" + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
        const createdAt = new Date().toISOString();
        await demoAddPhoto({ id, guestId, guestName: n, image, width: w, height: h, createdAt });
        return { id, createdAt };
      }
      await liveEnsureFolder(guestId, n);
      const id = await liveAddPhoto(guestId, n, image, w, h);
      return { id, createdAt: new Date().toISOString() };
    },

    /** Admin lists guest folders. */
    async listFolders() {
      if (isDemo) return demoListFolders();
      await requireAdmin();
      const { fs, db } = await sdk();
      try {
        const snap = await fs.getDocs(fs.query(fs.collection(db, "guestFolders"), fs.orderBy("updatedAt", "desc")));
        const folders = [];
        for (const d of snap.docs) {
          const data = d.data();
          const photos = await fs.getDocs(fs.query(
            fs.collection(db, "guestFolders", d.id, "photos"),
            fs.orderBy("createdAt", "desc")
          ));
          folders.push({
            guestId: d.id,
            name: data.name || "Guest",
            createdAt: ts(data.createdAt),
            updatedAt: ts(data.updatedAt),
            photoCount: photos.size,
            cover: photos.docs[0] ? photos.docs[0].data().image : ""
          });
        }
        return folders;
      } catch (e) {
        if (isPermission(e)) throw new AuthError("NotAdmin");
        throw e;
      }
    },

    /** Admin opens one guest folder. */
    async listPhotos(guestId) {
      if (!GUEST_ID.test(guestId)) throw new Error("Bad guest id");
      if (isDemo) return demoListPhotos(guestId);
      await requireAdmin();
      const { fs, db } = await sdk();
      try {
        const snap = await fs.getDocs(fs.query(
          fs.collection(db, "guestFolders", guestId, "photos"),
          fs.orderBy("createdAt", "desc")
        ));
        return snap.docs.map((d) => {
          const p = d.data();
          return {
            id: d.id,
            guestId,
            guestName: p.guestName || "",
            image: p.image || "",
            width: p.width || 0,
            height: p.height || 0,
            createdAt: ts(p.createdAt)
          };
        });
      } catch (e) {
        if (isPermission(e)) throw new AuthError("NotAdmin");
        throw e;
      }
    },

    /** Admin deletes one photo. */
    async deletePhoto(guestId, photoId) {
      if (isDemo) return demoDeletePhoto(guestId, photoId);
      await requireAdmin();
      const { fs, db } = await sdk();
      try {
        await fs.deleteDoc(fs.doc(db, "guestFolders", guestId, "photos", photoId));
      } catch (e) {
        if (isPermission(e)) throw new AuthError("NotAdmin");
        throw e;
      }
    }
  };
}

const PHOTO_STORE = createPhotoStore(CONFIG, (url) => import(url));
