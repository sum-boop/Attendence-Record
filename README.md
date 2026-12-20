# Hajri Register (26th–25th Attendance & Shift Tracker)

Cloud-synced PWA for tracking 26th–25th cycle attendance, shifts (A/B/C), duty/OT totals, and salary estimates across 5 languages (`en`, `hi`, `hr`, `pa`, `raj`).

## Project Structure

```text
├── index.html                  # App shell HTML, meta tags, theme flash & watchdog scripts
├── server.js                   # Express server for local development & Node hosting
├── scripts/
│   └── build-static.mjs        # Builds clean static bundle into dist/ for Cloudflare Pages
├── public/
│   ├── css/
│   │   └── styles.css          # Theme tokens, layout, components & responsive styles
│   ├── js/
│   │   ├── constants.js        # Storage keys, language meta, calendar & OAuth constants
│   │   ├── i18n.js             # Translation dictionaries (en, hi, hr, pa, raj)
│   │   └── app.js              # App logic, UI rendering, Firebase Auth & Firestore sync
│   ├── manifest.json           # PWA manifest
│   ├── sw.js                   # Service worker (offline cache; bypasses live Firebase config)
│   └── *.png / favicon.ico     # App icons
├── firebase-applet-config.json # Firebase client configuration
├── firebase-blueprint.json     # Firestore data schema blueprint
├── firestore.rules             # Firestore security rules
├── vercel.json                 # Vercel Node routing config
└── package.json
```

## Scripts

- `npm run dev` / `npm start` — Start local Express server on port `3000`.
- `npm run build` — Check `server.js` syntax and generate the static `dist/` folder (excludes `public/assets/aistudio/`).
- `npm run lint` — Syntax-check `server.js`.

## Deploying to Cloudflare (Workers Static Assets or Pages)

1. Push this repository to GitHub.
2. In **Cloudflare Dashboard → Workers & Pages → Create**:
   - **Build command:** `npm run build`
   - **Deploy command (Workers):** `npx wrangler deploy` (uses `wrangler.jsonc`, which serves `./dist`)
   - **Build output directory (Pages):** `dist`
3. After deploy, add your `*.workers.dev` / `*.pages.dev` (or custom) domain (e.g., `attendence-record.sa8518430.workers.dev`) to **Firebase Console → Authentication → Settings → Authorized domains**.
