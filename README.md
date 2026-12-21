# Volleyball Live

One site, one design, one data layout. No old files needed.

## Publish
1. **Firebase > Realtime Database > Rules**: delete everything, paste `firebase.rules.json`, Publish. (This replaces the old rules, so the old site stops working. Old data stays in the database untouched; delete it any time.)
2. **GitHub**: in your repo delete the old site files, then upload everything in this zip to the repo root and commit. `firebase-config.json` is your existing Firebase web config.
3. Open `https://YOURNAME.github.io/REPO/` and sign in with your admin Google account.

## Files
`index.html` the only page | `app.css` design | `main.js` router | `app.js` signed-in app | `lib.js` scoring engine, text, dialogs | `view.js` public score view | `watch.js` live data for viewers | `core.js` Firebase loader | `embed.js` Blogspot widget | `overlay.html` OBS overlays | `firebase.rules.json` rules

## Who does what
- **Admin**: approves organizers, sees every tournament and who owns it, can suspend anyone.
- **Organizer**: creates tournaments (own Blogspot URL), teams, fixtures, rules, content; approves scorers through a join link; can score.
- **Scorer**: opens the organizer's join link, requests access, scores once approved.
- **Public**: `#/v/<tournament id>` (link in Manage > Share), the Blogspot widget, or an OBS overlay.

## OBS overlays
`overlay.html?t=ID&v=wide|land|port|mini` (wide, 16:9 landscape, portrait 9:16, mini card). Optional `&s=` scale, `&lang=hi`, `&bg=green`.
