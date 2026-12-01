# Agent notes: nextjs-web-analytics

You are adding Amplitude web analytics to an existing Next.js App Router app. Copy files, not this app. `README.md` has the full contents of each file and the reasons behind them.

## Port into an existing app

1. Install `@amplitude/unified@1.2.9` with `--save-exact`. If the app already has `@amplitude/analytics-browser`, keep it instead and move the `autocapture` options into its `init()`. Never install both.
2. Copy `lib/amplitude.ts` and `components/AnalyticsProvider.tsx` as they are. Each starts with a `// Copy to <path>` line naming its destination. If the app uses `src/`, put both under `src/`.
3. Wrap `children` in `<AnalyticsProvider>` in the root `app/layout.tsx`. Add the import and the wrap; change nothing else in the layout.
4. Read the key from `NEXT_PUBLIC_AMPLITUDE_API_KEY`. Never hardcode it and never invent one. If `.env.local` doesn't exist in the project root, create it with the single line `NEXT_PUBLIC_AMPLITUDE_API_KEY=` and an empty value. If it exists without that variable, append the line. Never overwrite an existing `.env.local` or an existing value. Add the name, with an empty value, to the app's env template if it has one.
5. Audit every redirect: middleware or `proxy.ts`, route handlers, server actions that call `redirect()`, OAuth callbacks. Each must keep the query string, which means cloning `request.nextUrl` and changing only `pathname`, as in `proxy.ts`. Do not copy `proxy.ts` itself unless the app needs that redirect. On Next.js 13 to 15 the file is `middleware.ts` and the function is `middleware`.
6. Report every file you changed and every redirect you checked.
7. End your reply with these steps for the user, numbered, as written in `README.md` under "Get your API key": sign up if they have no account, copy the API key from Settings > Projects > their project > General, paste it after `NEXT_PUBLIC_AMPLITUDE_API_KEY=` in `.env.local`, check `.env.local` is gitignored, and restart the dev server.

## Do not

* Init inside `useEffect`, or call `initAll` anywhere but `lib/amplitude.ts`.
* Add a manual page view hook on `usePathname()`. Autocapture already sends `[Amplitude] Page Viewed`.
* Nest `serverZone` under `analytics`. It goes at the top level of `initAll`. EU projects use `'EU'`.
* Set a `sessionReplay` sample rate. This job doesn't record replays.
* Change `trackHistoryChanges: 'pathOnly'` unless the app's query strings mark genuinely different pages.
* Install packages that don't exist: `@amplitude/nextjs`, `@amplitude/analytics-nextjs`, `@amplitude/react`.
* Invent event names. This job sends only autocaptured events.

## Check your work

* With no key, the app runs and the console shows one `Amplitude is off` warning.
* With a key, load a URL with `?utm_source=test` that passes through a redirect. The final URL still has the UTMs, and the Network tab shows a `200` from `api2.amplitude.com`.
* In this folder, `npm run check:local` needs no account. `npm run verify` needs the full repo and harness keys.
