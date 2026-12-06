# Venus TA Manager — offline PWA

Static Progressive Web App. It talks to the existing Google Apps Script backend (same spreadsheet and same `/exec` URL) with a personal token. It works offline: trips and resized photos wait in IndexedDB and sync when the phone is back online.

This folder is ready for **GitHub Pages** (or any free static host). Do not put secrets in these files. Each engineer’s token is in their personal link, stored only on their phone after the first open.

## Preview locally

From the repo root:

```bash
python3 -m http.server 8765 --directory pwa
```

Then open http://127.0.0.1:8765/  — without `?e=&k=` you will see the “open your personal link” screen. Screenshots of the main states are in `../sample_output/pwa_*.png`.

## GitHub Pages (owner / assistant will do this with Ramachandran)

1. Create a GitHub account (or use an existing one) signed in as needed. **No password should be given to the assistant; Ramachandran signs in himself.**
2. Create a public repository, e.g. `venus-ta-pwa`.
3. Upload **the contents of this `pwa/` folder** to the repository root (index.html should be at the root of the repo, not inside a subfolder named pwa, unless you set Pages to serve `/pwa`).
4. Settings → Pages → Source: Deploy from a branch → `main` / root. Wait a minute.
5. The site will be `https://<user>.github.io/venus-ta-pwa/`.
6. In the spreadsheet: Venus Admin can later store this URL (Script Property `PWA_URL`) so “Employee personal links” can show `https://<user>.github.io/venus-ta-pwa/?e=...&k=...`. Until then, build the link by hand: PWA URL + the `?e=&k=` already used for the Apps Script web app.
7. On an iPhone: open the link in Safari → Share → Add to Home Screen. On Android: Chrome → Add to Home screen.

`pwa/config.js` already points at the current Apps Script deployment:

`https://script.google.com/macros/s/AKfycbwKdcVklNhfCtFplVIceZcKo-GpgbWXY2jRZYcLNZCUSsjddrPAYtbpdhl35rdZgR9a6A/exec`

## First-time backend steps (spreadsheet)

1. Open the Venus Expenses (Forms) spreadsheet as iamramachandransvg@gmail.com.
2. Venus Admin → **Upgrade sheet columns (after an update)** (adds Customers, Late Approvals, Sync Log, new Settings, new Log columns).
3. Venus Admin → **Seed / keep owner only (remove sample placeholders)** — removes `*@example.com` sample staff and keeps/adds Ramachandran only. Real employees already added are not deleted.
4. Venus Admin → **Reinstall triggers** — adds the 23:55 IST day-close job. Authorize if Google asks. **No new OAuth scopes were added** in this version; access was changed to “Anyone, even anonymous” so the PWA can call the API with only the personal token (see caveats).
5. EMAIL_MODE stays DRY_RUN until Ramachandran approves going live.

## Personal links

Same token as before (`?e=email&k=hmac`). Open:

`https://<pages-host>/?e=iamramachandransvg@gmail.com&k=<token>`

Venus Admin → Employee personal links still shows the Apps Script `/exec?e=&k=` links. After Pages is up, append the same query string to the Pages URL.

## Languages (v15)

Four languages: **Tamil** (Madurai Tamil-English mix, the default), **Telugu**, **English**, **Hindi**. Pick one in Settings, on the welcome screen, or on the login / Google-check screen. The choice is saved on the phone (`localStorage.venusLang`) and on the account (`language` column on Employees, via `setLanguage`), so a new phone picks it up. Telugu and Hindi are machine-drafted. All strings live in `i18n.js`, generated from `scripts/i18n/*.js` by `node scripts/gen_i18n.js` (do not edit `i18n.js` by hand). Admin screens stay in English.
