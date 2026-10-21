# Instrument a local page

A Vite page on `127.0.0.1`. Loading it sends `[Amplitude] Page Viewed`. The button sends `Builder Example Checked`. Nothing is deployed.

## Run

```bash
cp .env.example .env
npm ci
npm run dev
```

Open the printed localhost URL and click Track event. The page shows the user id it used.

## Check that it landed

```bash
npm run verify
```

`verify` starts the page, clicks the button with a headless browser, stops the page, and polls the Dashboard API until both events are ingested. The first run downloads Chromium for Playwright.

The nightly bot runs `npm ci && node verify.mjs` with the keys in its environment.
