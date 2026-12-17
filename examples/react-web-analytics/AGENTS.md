# Agent notes: react-web-analytics

Add Amplitude to an existing Vite and React Router app. Copy files, not the demo. README.md contains the full file contents and pinned CLI key flow.

## Port into an existing app

1. Install @amplitude/unified@1.2.9 with --save-exact, or preserve an existing analytics-browser client rather than installing both.
2. Copy src/lib/amplitude.ts and import it first from your browser entry, before createRoot and router rendering. Keep StrictMode and Vite client types.
3. Follow README.md's "If you're an AI agent" for keys, region, signup consent, preserving env values and final manual steps. Add public env names to the app's env template without real values.
4. Audit campaign redirects. Copy CampaignRedirect only where needed and keep its campaign allowlist. Leave auth callbacks and other auth redirects unchanged. Clean private URL data before init.
5. Report changed files and inspected redirects. Tell the user to restart and verify as in README.md.

## Do not

* Initialize inside useEffect or initialize anywhere except the integration module.
* Add a manual page view hook, a custom test event, a login or harness vocabulary to app code.
* Nest serverZone under analytics or hardcode a real key or region.
* Enable Replay sampling or Guides and Surveys for this job.
* Copy arbitrary queries or hashes across redirects or alter OAuth redirects.
* Put Secret Keys in VITE_ variables or print keys in logs or replies.
* Change pathOnly unless the app uses HashRouter or query strings represent distinct pages.

## Check your work

* Without a key, the app navigates, shows one warning and sends no requests.
* With a key, check a campaign URL, a route navigation and a query-only change.
* npm run check:local needs no account and intercepts all Amplitude traffic. npm run verify needs sandbox keys and the full repo.
