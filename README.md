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

## Deploying to Cloudflare Pages

1. Push this repository to GitHub.
2. Open **Cloudflare Dashboard → Workers & Pages → Create → Pages → Connect to Git**.
3. Set:
   - **Project name:** `myhajri` (gives `https://myhajri.pages.dev`)
   - **Build command:** `npm run build`
   - **Build output directory:** `dist`
4. After deploy, add `myhajri.pages.dev` (or your custom domain) to **Firebase Console → Authentication → Settings → Authorized domains**.
