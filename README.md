# VollyZync v2 — Live Volleyball Scoring & Tournament Platform

**Live Portal:** [https://itspdp.github.io/VollyZync/](https://itspdp.github.io/VollyZync/)

VollyZync is a zero-build, single-HTML (`index.html`) Google Material 3 Expressive web platform for local volleyball tournaments, hosted on GitHub Pages and powered by Firebase Realtime Database (Spark Free Plan) and Google Sign-In.

## Highlights

- **One Unified Portal (`index.html`):** Public Directory, Tournament Pages, Individual Match URLs (`#/t/<slug>/match/<id>`), Free Self-Service Tournament Creation (`#/create`), Scorer Deck, Organiser Workspace, Super Admin Control Center, and Chromeless OBS Broadcast Overlay (`#/overlay`).
- **Material 3 Expressive & Bilingual (`EN | हिंदी`):** 6 sports-friendly accent colours, Light / Dark / Sunlight High-Contrast modes, automatic WCAG contrast text, `Plus Jakarta Sans` + `Noto Sans Devanagari` fonts, floating language toggle, unified Settings & Account menu, and an upward-popping 4-button Footer Contact Card.
- **Built for Firebase Spark Free Plan (200–700 Viewers):** Spark-Safe Hybrid transport reserves Realtime WebSocket connections for Scorers, Organisers, Admin, and OBS Overlays while public pages and Blogger embeds use adaptive REST ETag polling (paused automatically when browser tabs are hidden).
- **Zero Firebase Storage Required:** Promo images (`< 500 KB`, 24-hour auto-expiry) and Tournament Posters (up to `5 MB`, 10-day auto-expiry with automatic `< 35 KB` homepage thumbnails) work directly over HTTPS URLs or client-side compressed uploads.
- **Pure Scoring & Standings Engine (`js/engine/engine.js`):** Custom set targets before or mid-match, automatic deciding-set and midpoint court-switch detection, 30-step persistent Undo, offline score queueing with lease recovery, strict transaction-based Scorer Takeover Lease, Group-Wise Pools or No-Group single tables, and zero-manual-entry automatic standings.

---

## Quick Guide: Testing on the Live URL

Open **[https://itspdp.github.io/VollyZync/](https://itspdp.github.io/VollyZync/)** in Chrome or Safari (avoid WhatsApp/Instagram in-app browsers when testing Google Sign-In).

### 1. Test the Public Experience (No Sign-In Needed)
1. **Homepage (`#/`):** Check the **Live Matches Right Now** strip, ongoing/upcoming tournament cards, and search bar.
2. **Theme & Language:**
   - Tap the floating **`हिंदी`** / **`English`** pill tucked under the top-right header edge to switch languages.
   - Tap the top-right **Settings (⚙)** menu to switch between the 6 accent colours and **Light / Dark / Sunlight** display modes.
3. **Tournament & Individual Match Pages:**
   - Open any tournament (`#/t/<slug>`). Inspect the Live Scoreboard, multi-court switcher, **Results**, **Table** (auto-computed standings), **Fixtures**, and **Info** (description + 3 public committee contacts with WhatsApp & Call buttons).
   - Tap any fixture or **Open Match Page** to test its shareable individual URL (`#/t/<slug>/match/<id>`), QR modal, and **WhatsApp Score** share button.
4. **Footer Contact Card:** Scroll to the bottom and tap **Contact** to verify the 4-button card pops upward cleanly above the navigation bar and closes on `Escape` or outside tap.

### 2. Test Self-Service Tournament Creation (Organiser Flow)
1. Tap **New Tournament** on the homepage (`#/create`) and sign in with Google.
2. Complete the 4-step wizard:
   - **Step 1:** Enter Tournament Name, URL slug, Description (up to 1000 chars), Dates, Venue, Courts, Accent Colour, and optional Poster (up to 5 MB, 10-day expiry).
   - **Step 2:** Enter all **3 required committee contacts** (Primary WhatsApp + 2 Committee Members).
   - **Step 3:** Confirm default match rules (Best of 1/3/5 sets, regular & deciding points, 3-2-1-0 or 2-0 standings points).
   - **Step 4:** Choose **Single Table (No Groups)** or **Group-Wise (Pools)** on the visual Pool Board, add teams inline or via **Paste List**, and toggle auto-generated Round-Robin matches (blank date & time).
3. Submit to view your **Unique Tournament Link**, scannable **QR code**, and **WhatsApp Admin to Approve** button (pre-filled with your link).
4. Open **Manage** (`#/organiser`) to test:
   - **Info:** Edit tournament details (tracks the post-approval edit limit, default 5 edits).
   - **Teams & Schedule:** Add/edit/move teams, create/rename pools, generate per-pool Round-Robin fixtures, or add knockout matches (0 edits spent).
   - **Promo:** Update Announcement Message, scrolling Ticker, Prize List, and Break Banners (with `< 500 KB` 24-hour photo upload).
   - **Scorers:** Approve or reject users who tap **Apply as Scorer** on your tournament page.

### 3. Test Live Scoring & Takeover (Scorer Flow)
1. Open **Score** (`#/scorer`) from the bottom bar or side rail (available to tournament owners, approved scorers, and Admin).
2. Tap a scheduled fixture or **Start New Match**, confirm teams, court, custom set points (any positive integer), and first serve, then tap **Start Match**.
3. On the **Scoring Deck**:
   - Tap the oversized `+1 POINT` team pads (or on a laptop use keyboard shortcuts: `A`/`←` left team, `B`/`→` right team, `Z` Undo, `S` Switch Serve, `P` Pause).
   - Test **Undo** (30 steps), **Timeout** (30s countdown), **Pause** (triggers Break Banner on public pages & OBS), **Rules** (edit targets/sets mid-match without losing history), **Match Note** (live scoreboard note), **Fix Score**, **Discard Match**, and **Sunlight** high-contrast mode.
   - Open the same court URL on a second phone/tab to verify **View-Only** mode and the **Request Takeover** modal (**Cancel** changes nothing; **Take Over Now** transfers control atomically).
   - Finish a set to see the giant **SET WON** screen, then complete the match and tap **Finish & Save Result** to watch the public Standings Table update automatically.

### 4. Test Super Admin, OBS Overlay & Blogger Embed
- **Super Admin (`#/admin/tournaments`):** Sign in with the bootstrap Admin Google account to approve pending tournaments, apply/remove/reset the 5-edit info limit (globally or per tournament), manage People/Results/Adjustments, configure the Blogger Page Layout, edit Site Settings (Auto-Approve ON/OFF, Admin WhatsApp, Footer buttons), and run **Health Check**.
- **OBS Overlay Preview:** Open `https://itspdp.github.io/VollyZync/index.html#/overlay?t=<your-slug>&court=1&s=0.6&bg=green` in a new tab (replace `<your-slug>` with an active tournament slug).

---

## Full App Setup Guide (Deploy Your Own Instance)

### 1. Project Structure

~~~text
/
├── index.html                  # Single unified portal shell (Public, Scorer, Organiser, Admin, OBS Overlay)
├── manifest.json               # PWA manifest
├── sw.js                       # Versioned app-shell Service Worker
├── og-image.png                # 1200x630 static WhatsApp/social preview card
├── icon-192.png                # 192x192 favicon & home screen app icon
├── firebase-config.json        # Public Firebase web app config
├── site-config.json            # App version, Admin bootstrap UID, theme presets & defaults
├── firebase.rules.json         # Production RTDB security rules
├── css/
│   ├── tokens.css              # M3 Expressive tokens (Light, Dark, Sunlight, typography, motion)
│   ├── components.css          # Header, nav, cards, tabs, dialogs, sheets, snackbar, upward contact card
│   ├── views.css               # Homepage, live hero, pool board, scorer deck layouts
│   └── overlay.css             # 1920x1080 widescreen OBS broadcast overlay styles
├── js/
│   ├── app.js                  # Entry point, shell controller, router & chromeless overlay switch
│   ├── engine/engine.js        # Pure zero-DOM scoring, standings & guarded Round-Robin engine
│   ├── core/                   # sdk-config, dom, media, i18n, qr, firebase, transport, router, ui
│   ├── i18n/                   # en.json, hi.json (conversational Devanagari)
│   └── views/
│       ├── auth/               # auth-view.js
│       ├── public/             # directory.js, live-hero.js, tournament.js, match-view.js
│       ├── scorer/             # my-matches.js, setup-stepper.js, deck.js
│       ├── organiser/          # team-pool-board.js, create-tournament.js, workspace.js
│       ├── admin/              # admin-shell, tournaments, teams, fixtures, people, results,
│       │                       # layout-builder, settings, health
│       └── overlay/            # obs-overlay.js
├── embed/
│   └── embed.js                # Shadow-DOM Blogger embed widget
├── tests/
│   ├── package.json            # Dev-only test scripts (website stays zero-build)
│   ├── engine.test.mjs         # Node unit tests for scoring, standings & guarded fixtures
│   ├── rules.test.mjs          # Firebase Emulator RBAC, lease & edit-limit security rules tests
│   └── load-test.mjs           # 700-viewer adaptive ETag polling simulator
└── docs/
    ├── TROUBLESHOOTING.md
    ├── ADMIN_GUIDE_EN.md
    └── ADMIN_GUIDE_HI.md
~~~

### 2. Create & Configure Firebase (Spark Free Plan)
1. Go to the [Firebase Console](https://console.firebase.google.com/) and create a project (stays on the free **Spark** plan — no billing card or Firebase Storage required).
2. **Register a Web App:** In **Project Settings → General → Your apps**, register a Web app and copy the config into `firebase-config.json`.
3. **Enable Google Sign-In:** Go to **Authentication → Sign-in method** and enable **Google**.
4. **Add Authorized Domains:** Go to **Authentication → Settings → Authorized domains** and add your GitHub Pages domain (for example `yourusername.github.io`) plus any custom domain.
5. **Create Realtime Database:** Go to **Realtime Database → Create Database** (pick `asia-southeast1` for low latency in India). Confirm `databaseURL` in `firebase-config.json` matches your database URL.
6. **Set Your Super Admin Bootstrap UID:**
   - Sign in once on your deployed site (or check **Authentication → Users** in Firebase Console) and copy your **User UID**.
   - Put that exact UID into:
     1. `site-config.json` → `"adminBootstrapUid"`
     2. `firebase.rules.json` → replace every instance of the bootstrap UID string.
   - Never hardcode email addresses in JavaScript or security rules.
7. **Publish Security Rules:** Copy the entire contents of `firebase.rules.json` into **Realtime Database → Rules** and click **Publish**.

### 3. Customize Site Defaults & Social Preview Image
- **`site-config.json`:** Update `appName`, `taglineEn`, `taglineHi`, `adminWhatsapp`, `contactButtons`, and `autoApproveTournaments` defaults if desired. Once deployed, Super Admin can edit all of these live in **Admin → Site Settings** (stored in `/site/settings`).
- **Social Link Preview (`og-image.png` & `index.html`):**
  - WhatsApp, Telegram, and Facebook crawlers read static `<meta property="og:image">` tags without running JavaScript.
  - Update the `og:url`, `og:image`, and `twitter:image` URLs in `index.html` to point to your own GitHub Pages URL.
  - Replace `og-image.png` (`1200×630` PNG) and `icon-192.png` (`192×192` PNG) in the repo root to customize your brand preview card and app icon.

### 4. Deploy on GitHub Pages (No Build Step)
1. Push the repository files to the `main` branch on GitHub.
2. Open **Repository → Settings → Pages**.
3. Under **Build and deployment**, select **Deploy from a branch**, pick **`main`** and **`/ (root)`**, and click **Save**.
4. Visit your live GitHub Pages URL, sign in with your Super Admin Google account, and open **Admin → Health Check** to verify all checks report **OK**.
5. Open **Admin → Site Settings**, configure your **Admin WhatsApp Number**, **Auto-Approve** preference, **Info Edit Limit** preference, and **Footer Contact Buttons**, then click **Save**.

### 5. Embed Live Scores on Blogger
1. Open **Admin → Page Layout**, toggle and reorder your desired sections, and copy the 2-line **Blogger Embed Snippet**.
2. In Blogger, open your post in **HTML view** and paste:

~~~html
<div class="vz-embed" data-tournament="your-slug" data-base="[https://itspdp.github.io/VollyZync](https://itspdp.github.io/VollyZync)"></div>
<script type="module" src="[https://itspdp.github.io/VollyZync/embed/embed.js?v=2](https://itspdp.github.io/VollyZync/embed/embed.js?v=2)"></script>
~~~

The widget renders inside **Shadow DOM** for complete CSS isolation from Blogger themes and loads `Plus Jakarta Sans` + `Noto Sans Devanagari` automatically.

**Fallback for restrictive templates:** If a Blogger theme strips `<script type="module">`, embed the tournament page in a responsive iframe:

~~~html
<iframe src="[https://itspdp.github.io/VollyZync/index.html#/t/your-slug](https://itspdp.github.io/VollyZync/index.html#/t/your-slug)" style="width:100%;min-height:900px;border:0;border-radius:20px;" loading="lazy"></iframe>
~~~

### 6. OBS Studio Broadcast Overlay Setup
1. Open **Admin → Page Layout** and copy the **OBS Browser Source URL**:

~~~text
[https://itspdp.github.io/VollyZync/index.html#/overlay?t=your-slug&court=1&s=1&lang=en](https://itspdp.github.io/VollyZync/index.html#/overlay?t=your-slug&court=1&s=1&lang=en)
~~~

2. In OBS Studio, add a **Browser Source** with width **1920** and height **1080** (transparent background by default).
3. Supported query parameters:
   - `t=<slug>` — Tournament slug
   - `court=1` — Court ID
   - `s=1` — Scale multiplier (use `0.667` for a `1280×720` canvas)
   - `lang=hi` or `lang=en` — Overlay language
   - `bg=green` — Solid chroma-key green background

### 7. Spark Plan Scale & Bandwidth Playbook (200–700 Viewers)
- **Keep Viewer Transport Mode on `Spark-Safe Hybrid`** (default in **Admin → Site Settings**). Scorers, Organisers, Admin, and OBS Overlays stay safely inside Spark's 100 simultaneous WebSocket connection limit while public viewers poll the tiny hot live node over REST with ETag caching.
- **Monitor usage** in **Firebase Console → Realtime Database → Usage**. If monthly download approaches 80% of Spark's 10 GB free cap, increase **Polling Interval When Live** in **Admin → Site Settings** from `5000` ms to `8000`–`10000` ms.
- **Auto-expiring media cleanup:** Expired 24-hour promo photos and 10-day posters are hidden immediately on public views and purged automatically when Admin or Organisers open the workspace (or manually via **Admin → Health Check → Purge All Expired Temp Images Now**).

### 8. Local Development & Automated Tests
No build step is needed to run locally—serve the root folder with any static HTTP server:

~~~bash
npx serve .
# or
python3 -m http.server 8080
~~~

Run the pure scoring/standings unit tests, 700-viewer polling load test, and Firebase Emulator security rules tests from `/tests`:

~~~bash
cd tests
npm test              # Pure scoring, standings & guarded fixture unit tests
npm run test:load     # 700-viewer adaptive ETag polling simulation
npm install           # Required once before running Firebase Emulator rules tests
firebase emulators:exec --only database "npm run test:rules"
~~~

---

## Documentation
- `docs/TROUBLESHOOTING.md` — Fixes for in-app browsers, auth domains, takeover leases, Blogger embeds, OBS sizing, and Spark quotas.
- `docs/ADMIN_GUIDE_EN.md` — Quick guide in English for admins, organisers, and scorers.
- `docs/ADMIN_GUIDE_HI.md` — Quick guide in conversational Hindi (देवनागरी).
