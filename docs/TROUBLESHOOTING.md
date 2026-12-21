# VollyZync v2 — Troubleshooting Guide

### 1. Google Sign-In fails inside WhatsApp, Instagram, or Facebook
Google blocks OAuth popups inside in-app WebViews. VollyZync detects in-app browsers automatically and shows a Copy Link notice. Tap **Copy**, open **Chrome** (Android) or **Safari** (iPhone), paste the URL, and sign in normally.

### 2. "Unauthorized Domain" error during Sign-In
Open **Firebase Console -> Authentication -> Settings -> Authorized domains** and add the exact domain where you host VollyZync (for example `yourusername.github.io`). Changes apply within 30 seconds.

### 3. Admin screen says "Waiting for Approval" or does not show Admin tools
Check two places:
1. Open **Firebase Console -> Authentication -> Users** and copy your exact **User UID**.
2. Confirm that UID is identical in both `site-config.json` (`adminBootstrapUid`) and `firebase.rules.json` (and click **Publish** in Firebase Rules).

### 4. Second scorer cannot tap points ("Another scorer is scoring this court")
This is intentional lease protection to stop two phones from overwriting each other's scores.
- To take over cleanly, tap **Request Takeover** and confirm **Take Over Now**.
- Tapping **Cancel** leaves the original scorer untouched.

### 5. "All matchups already exist" when clicking Generate Round-Robin
To prevent accidental duplicate/unlimited fixture spam, the generator skips any two teams that already have a scheduled, live, or completed fixture in that group (or No-Group league). If you need a rematch or knockout match (like a Semi-Final or Final), use **+ Add Fixture**.

### 6. Uploaded promo banner or poster disappeared automatically
VollyZync runs 100% on the Firebase Spark free plan without Firebase Storage:
- Promo banners, prize photos, and uploaded team logos (`< 500 KB`) expire automatically after **24 hours**.
- Tournament posters (up to `5 MB`) expire automatically after **10 days**.
For permanent images that never expire, host the image on any HTTPS host and paste its `https://` URL instead.

### 7. Spark Monthly Download Quota Approaching 10 GB
Open **Firebase Console -> Realtime Database -> Usage**.
1. Confirm **Admin -> Site Settings -> Viewer Transport Mode** is set to **Spark-Safe Hybrid**.
2. Increase **Polling Interval When Live (ms)** from `5000` to `8000` or `10000` to immediately cut viewer bandwidth by 40%–50%.
3. Open **Admin -> Health Check** and click **Purge All Expired Temp Images Now**.

### 8. Blogger post shows blank area or stripped script
Some older Blogger themes block ES module scripts or strip tags when pasted in Compose view.
- Always switch the Blogger editor to **HTML view** before pasting the 2-line snippet.
- Make sure `data-base` matches your live GitHub Pages URL with `https://` and no trailing slash.
- If your Blogger theme still strips `<script type="module">`, use the responsive `<iframe>` fallback listed in `README.md`.

### 9. OBS Overlay looks cut off or too small
Set the OBS Browser Source width to **1920** and height to **1080** (with `&s=1`). If streaming at 1280x720, set width to **1280**, height to **720**, and change `&s=1` to `&s=0.667`.
