# VollyZync v2 — Unified Live Volleyball Scoring & Tournament Platform

VollyZync v2 is a zero-build, single-HTML (`index.html`) Google Material 3 Expressive platform hosted on GitHub Pages and powered by Firebase Realtime Database (Spark Free Plan) + Google Sign-In.

## Key Capabilities

- **One Unified Portal (`index.html`):** Public Homepage (Live Matches, Ongoing Tournaments, Create/Start Tournament), Tournament Pages, Dedicated Individual Match URLs (`#/t/<slug>/match/<id>`), Scorer Deck, Restricted Organiser Studio, Full Admin Center, and Chromeless OBS Broadcast Overlay (`#/overlay`).
- **Material 3 Expressive + 6-Colour Theme Picker:** Top-bar Theme button lets every visitor switch between 6 sports-friendly colours and Light / Dark / Sunlight High-Contrast modes, with automatic WCAG luminance contrast text adaptation and `Plus Jakarta Sans` + `Noto Sans Devanagari` typography.
- **Pure Scoring, Standings & Anti-Spam Fixture Engine (`js/engine/engine.js`):**
  - Custom set targets (any positive number) before or mid-match without corrupting set history.
  - Supports **Group-Wise (Pools)** and **No-Group (Single Open Table)** tournaments.
  - Guarded Round-Robin auto-generator creates fixtures with blank date & time, prevents duplicate matchups, and enforces hard caps (max 16 teams/group, max 250 fixtures/tournament).
  - Automatic standings computed directly from match results with zero manual entry.
- **Spark-Safe Scale (200–700 Viewers on Free Plan):** Scorers, Organisers, Admin, and OBS Overlays use Realtime WebSocket connections; public viewers and Blogger embeds use Adaptive REST ETag polling (paused when tabs are hidden) so Firebase Spark's 100-connection limit is never exhausted.
- **Spark-Free Auto-Expiring Media (Zero Firebase Storage):**
  - Promo banners, prize photos, and team logos support `https://` URLs OR compressed uploads (`< 500 KB`) that auto-expire after **24 hours**.
  - Tournament Posters accept uploads up to **5 MB** with **10-day automatic expiry**.
- **Shadow-DOM Blogger Embed (`embed/embed.js`):** Loaded by a tiny 2-line snippet isolated from any Blogger theme and controlled live by Admin's Page Layout Builder.

---

## Zero-to-Live Deployment Guide

### 1. Combine All 4 ZIP Parts
Extract all four VollyZync v2 ZIP files into the same repository root folder:
1. `vollyzync-v2-part1-core-engine-rules.zip`
2. `vollyzync-v2-part2-public-scorer-organiser.zip`
3. `vollyzync-v2-part3-admin-workspace.zip`
4. `vollyzync-v2-part4-embed-overlay-tests-docs.zip`

After extraction, `index.html`, `manifest.json`, `sw.js`, `firebase-config.json`, `site-config.json`, `firebase.rules.json`, `css/`, `js/`, `embed/`, `tests/`, and `docs/` sit cleanly at the repository root.

### 2. Configure Firebase (Spark Free Plan)
1. Open the Firebase Console for your project (`vollyzynclite`).
2. **Authentication -> Sign-in method:** Enable **Google**.
3. **Authentication -> Settings -> Authorized domains:** Add your GitHub Pages domain (for example `yourusername.github.io`) and any custom domain.
4. **Realtime Database:** Confirm your database exists in `asia-southeast1`.
5. **Admin Bootstrap UID:** In **Authentication -> Users**, copy your Admin User UID and verify it matches `adminBootstrapUid` in `site-config.json` and the bootstrap UID in `firebase.rules.json` (currently `G70T07UXaKYo7PxbvklD77qcdhB3`). Never place email addresses in code, rules, or public data.
6. **Publish Security Rules:** Copy the entire contents of `firebase.rules.json` into **Realtime Database -> Rules** and click **Publish**.

### 3. Deploy to GitHub Pages (No Build Step)
1. Commit and push the extracted root folder to the `main` branch of your GitHub repository.
2. Open **Repository -> Settings -> Pages**, choose **Deploy from a branch** (`main` / `/ (root)`), and save.
3. Open your live GitHub Pages URL, sign in with your Admin Google account, and open **Admin -> Health Check** to confirm all checks show **OK**.

### 4. Create Your First Tournament
1. Click **Create / Start Tournament** on the Homepage (or **Admin -> Tournaments -> New Tournament**).
2. Follow the 6-step guided wizard:
   - **Step 1:** Name, URL slug, accent colour, and optional Tournament Poster (up to 5 MB, 10-day expiry).
   - **Step 2:** Dates, venue, Google Maps link, and courts.
   - **Step 3:** Default sets, regular/deciding points, and standings points system.
   - **Step 4:** Choose **No Group (Single Open Table)** or **Group-Wise (Pools)** and bulk paste team names.
   - **Step 5:** Auto-generate Round-Robin fixtures (date & time left blank automatically).
   - **Step 6:** Set status to Upcoming or Live Now and optionally paste your Blogger post URL into **Public Score Link**.

### 5. Approve Volunteers & Share the Score Link
1. Volunteers open the portal, click **Sign in / Register**, choose **Scorer** or **Organiser**, enter their display name, and stay on the live waiting screen.
2. In **Admin -> People**, click **Approve**, toggle their roles (Scorer, Organiser, or both), and check the tournaments they belong to. Their screen unlocks automatically within a second.
3. Once you paste the Blogger post URL into **Edit Tournament -> Public Score Link**, only assigned Scorers, Organisers, and Admin can view it under **Share Link** (with Copy, Share, and offline QR code).

### 6. Embed on Blogger (2-Line Snippet)
1. Go to **Admin -> Page Layout**, toggle and reorder your sections, and click **Copy Snippet**.
2. In Blogger, create a post, switch to **HTML view**, and paste the 2 lines:

```html
<div class="vz-embed" data-tournament="your-slug" data-base="https://yourusername.github.io/your-repo"></div>
<script type="module" src="https://yourusername.github.io/your-repo/embed/embed.js?v=2"></script>
```

**Fallback for restrictive blog themes or CSP environments:** If a Blogger template strips `<script type="module">`, embed the unified tournament page inside a responsive iframe instead:

```html
<iframe src="https://yourusername.github.io/your-repo/index.html#/t/your-slug" style="width:100%;min-height:900px;border:0;border-radius:20px;" loading="lazy"></iframe>
```

### 7. OBS Studio Broadcast Overlay Setup
1. Go to **Admin -> Page Layout** and copy the **OBS Browser Source URL**:
   `https://yourusername.github.io/your-repo/index.html#/overlay?t=your-slug&court=1&s=1&lang=en`
2. In OBS Studio, add a **Browser Source** set to **1920 x 1080** with transparent background.
3. Supported query parameters:
   - `t=<slug>` — Tournament slug
   - `court=1` — Court ID
   - `s=1` — Scale multiplier (e.g. `0.667` for 720p canvas)
   - `lang=hi` or `lang=en` — Broadcast language
   - `bg=green` — Chroma-key green screen background

### 8. Running Automated Tests (Development Only)
The production website requires zero build tools. Developers can run the pure unit tests, Firebase Emulator rules tests, and 700-viewer load simulation from `/tests`:

```bash
cd tests
npm test              # Pure scoring, standings & guarded fixture unit tests
npm run test:load     # 700-viewer adaptive polling simulation (mock server)
npm install           # Required only once before running Firebase Emulator rules tests
firebase emulators:exec --only database "npm run test:rules"
```

---

## Additional Guides
- `docs/TROUBLESHOOTING.md` — Common fixes for phones, Blogger, OBS, and Firebase quotas.
- `docs/ADMIN_GUIDE_EN.md` — Plain-English quick guide for tournament admins and volunteers.
- `docs/ADMIN_GUIDE_HI.md` — Conversational Hindi (देवनागरी) quick guide.


---

## v2.1 Role & Self-Service Model
- **Free Self-Service Tournament Creation (`#/create`):** Any signed-in user can create a free volleyball tournament with a 1000-character description, 3 public committee contacts (Primary WhatsApp + 2 Committee Members), a 5 MB 10-day poster (with automatic `< 35 KB` homepage thumbnail), and Group-Wise or No-Group teams & guarded blank-time Round-Robin fixtures.
- **Super Admin Approval & WhatsApp Link:** Under **Admin -> Site Settings**, toggle **Auto-Approve New Tournaments (ON/OFF)** and enter the **Admin WhatsApp Number**. Organisers receive a pre-filled WhatsApp Admin approval button with their unique tournament URL and direct Admin Review link.
- **5 Post-Approval Edits Cap:** After a tournament is approved, the Organiser gets **5 edits** for tournament details, teams, and fixtures before contacting Support (Super Admin has unlimited edits and a one-click **Reset Edits (0/5)** button).
- **Per-Tournament Scorer Applications:** Anyone can apply as a Scorer on any tournament page; that tournament's **Organiser** (or **Super Admin**) approves or removes them directly. Approved Scorers can also push a quick **Live Match Note** (`<= 140 chars`) onto the public scoreboard & OBS overlay while Ticker, Prizes, and Break Banners remain strictly Organiser/Admin-only.
