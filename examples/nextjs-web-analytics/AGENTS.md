# Agent notes: nextjs-web-analytics

You are adding Amplitude web analytics to an existing Next.js App Router app. Copy files, not this app. `README.md` has the full contents of each file and the reasons behind them.

## Port into an existing app

1. Install `@amplitude/unified@1.2.9` with `--save-exact`. If the app already has `@amplitude/analytics-browser`, keep it instead and move the `autocapture` options into its `init()`. Never install both.
2. Copy `lib/amplitude.ts` and `components/AnalyticsProvider.tsx` as they are. Each starts with a `// Copy to <path>` line naming its destination. If the app uses `src/`, put both under `src/`.
3. Wrap `children` in `<AnalyticsProvider>` in the root `app/layout.tsx`. Add the import and the wrap; change nothing else in the layout.
4. Get the API key and write `.env.local` exactly as `README.md` says under "If you're an AI agent". That section is the one source for key handling: never hardcode or invent a key, never overwrite an existing value. Add the name, with an empty value, to the app's env template if it has one.
5. Audit every redirect that campaign links pass through: middleware or `proxy.ts`, route handlers, server actions that call `redirect()`. Each must copy only the campaign params the app tracks onto the new URL, as in `proxy.ts`. Never clone `request.nextUrl`, which forwards every param. Leave OAuth callbacks and other auth redirects unchanged. Do not copy `proxy.ts` itself unless the app needs that redirect. On Next.js 13 to 15 the file is `middleware.ts` and the function is `middleware`.
6. Report every file you changed, every redirect you checked, and which ones you left alone.
7. End your reply as that README section says: restart and verify steps, plus the manual key steps if the CLI path didn't finish.

## Do not

* Init inside `useEffect`, or call `initAll` anywhere but `lib/amplitude.ts`.
* Add a manual page view hook on `usePathname()`. Autocapture already sends `[Amplitude] Page Viewed`.
* Nest `serverZone` under `analytics`, or hardcode it. It goes at the top level of `initAll` and follows `NEXT_PUBLIC_AMPLITUDE_REGION`.
* Set a `sessionReplay` sample rate. This job doesn't record replays.
* Change `trackHistoryChanges: 'pathOnly'` unless the app's query strings mark genuinely different pages.
* Install packages that don't exist: `@amplitude/nextjs`, `@amplitude/analytics-nextjs`, `@amplitude/react`.
* Invent event names. This job sends only autocaptured events.

## Check your work

* With no key, the app runs and the console shows one `Amplitude is off` warning.
* With a key, load a URL with `?utm_source=test` that passes through a campaign redirect. The final URL still has the UTMs, and the Network tab shows a `200` from `api2.amplitude.com`.
* In this folder, `npm run check:local` needs no account. `npm run verify` needs the full repo and harness keys.
