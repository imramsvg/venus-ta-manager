# Venus TA Manager

Offline-capable PWA for Venus Sorting Technologies travel and daily expense reports.

**Live app:** https://imramsvg.github.io/venus-ta-manager/

Open your personal link (sent by the office) once. It looks like:

`https://imramsvg.github.io/venus-ta-manager/?e=you@email.com&k=…`

The token is stored only on your phone. Do not post or share someone else’s link.

This repository holds only the public app shell (HTML, CSS, JS, icons). The spreadsheet, employee list and tokens stay in Google Apps Script / Sheets, not here.

## iPhone / Android

- iPhone: open your personal link in Safari → Share → Add to Home Screen.
- Android: open the link in Chrome → Add to Home screen.

The app works offline. Trips and photos are saved on the phone and sync when you are back online.

## For the office

The backend is the existing Google Apps Script web app (same spreadsheet). After a day, reports close at midnight IST.

GitHub Pages is served from the `main` branch (repository root), or from the Deploy GitHub Pages workflow in `.github/workflows/`.

## Languages

Four languages: **Tamil** (Tamil-English mix, the default), **Telugu**, **English** and **Hindi**. Pick one on the first screen or in Settings. Your choice is saved on the phone and on your account, so a new phone opens in the same language. Telugu and Hindi text is machine-drafted.
