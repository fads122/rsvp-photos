# Reden & Josefa — guest photos

Standalone reception photo project. It is separate from the invitation in `C:\reden-josefa-rsvp`.

Guests scan a QR code, open the photo page on their phone, enter their name, and take pictures. Each phone gets its own folder in the admin page, labeled with that guest's name. Two phones can use the same name and still stay in separate folders.

Sending a photo needs a connection: Wi-Fi, a hotspot, or mobile data. If the phone is offline, the page asks the guest to connect and send again.

Photos are compressed on the phone and saved in Firestore. Firebase Storage is not used.

## Open in Cursor

1. In Cursor, choose **File → Open Folder**.
2. Open `C:\reden-josefa-photos`.

## Run it locally

From this folder, start a small local server:

```powershell
python -m http.server 5500
```

Then open:

- Start page: http://127.0.0.1:5500/
- Guest camera, demo: http://127.0.0.1:5500/photos.html?demo=1
- Admin folders, demo: http://127.0.0.1:5500/admin.html?demo=1

Demo mode keeps photos in that browser only. The demo admin password is `demo`. Use demo mode for trying the flow. Do not use the live pages for test photos.

Without `?demo=1`, the pages use the Firebase project already configured in `js/config.js`, the same project as the invitation. Live saving will not work until the rules in `firebase/firestore.rules` are published in the Firebase console. Those rules have not been published.

The live rules let a guest add their own folder and photos, but not read other guests' photos. Only a logged-in admin can list folders, open photos, or delete a photo. The file also keeps the existing RSVP rules, so publishing it does not remove RSVP access.

## QR code

No deployed address for this photo project was found. The QR code currently points at the placeholder:

`https://YOUR-SITE.vercel.app/photos.html`

A printable copy is in `qr/guest-photos-qr-placeholder.png`.

In admin, enter the real guest page address, choose **Update QR**, then **Download QR**. The address is saved in that browser.

The camera needs a secure page: HTTPS, or localhost while testing. A phone opening a plain `http://` address on the local network may block the live camera. **Choose a photo** still works as a fallback.

## Pages

- `photos.html` — guest name and camera
- `admin.html` — admin login, guest folders, QR download
- `index.html` — links to those pages
