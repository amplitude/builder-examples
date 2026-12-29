# Agent notes: nextjs-session-replay

You are adding Amplitude session replay to an existing Next.js App Router app. Copy files, not this app. `README.md` has the full contents of each file and the reasons behind them.

## Port into an existing app

1. Install `@amplitude/unified@1.2.9` with `--save-exact`. If the app already has `@amplitude/analytics-browser`, keep it instead, install `@amplitude/plugin-session-replay-browser`, and add the plugin before its `init()`. Never install both SDKs.
2. If the app already has `lib/amplitude.ts` from the web analytics example, add only the `sessionReplay` line. Otherwise copy `lib/amplitude.ts` and `components/AnalyticsProvider.tsx` as they are. Each starts with a `// Copy to <path>` line naming its destination. If the app uses `src/`, put both under `src/`.
3. Wrap `children` in `<AnalyticsProvider>` in the root `app/layout.tsx`. Add the import and the wrap; change nothing else in the layout.
4. Get the API key and write `.env.local` exactly as `README.md` says under "If you're an AI agent". That section is the one source for key handling: never hardcode or invent a key, never overwrite an existing value. Add the name, with an empty value, to the app's env template if it has one.
5. Find elements that render personal data as text (emails, names, account numbers, addresses) and add `amp-mask`, or `amp-block` for images of documents. Inputs are already masked. Do not use CSS Modules class names as masking selectors.
6. If the app sets a `Content-Security-Policy`, add the Amplitude hosts from the README's Gotchas to `connect-src`.
7. Report every file you changed, every element you masked or blocked, and any CSP header you found.
8. End your reply as that README section says: restart and verify steps, plus the manual key steps if the CLI path didn't finish. Say that `sampleRate: 1` records every session, that Session Replay Settings in Amplitude can override it, and that it should be lowered before production.

## Do not

* Init inside `useEffect`, or call `initAll` anywhere but `lib/amplitude.ts`.
* Mount the provider in a `page.tsx` or a layout keyed on the pathname.
* Nest `serverZone` under `analytics`, or hardcode it. It goes at the top level of `initAll` and follows `NEXT_PUBLIC_AMPLITUDE_REGION`.
* Add `amp-unmask` to inputs, or lower the mask level, unless the user asks.
* Put personal data in `placeholder`, `title`, `alt`, `aria-label` or `data-*` attributes. Masking does not cover attributes.
* Install packages that don't exist: `@amplitude/nextjs`, `@amplitude/analytics-nextjs`, `@amplitude/react`.
* Invent event names. This job sends only autocaptured events.

## Check your work

* With no key, the app runs and the console shows one `Amplitude is off` warning.
* With a key, on `http://localhost:3000` (not `127.0.0.1`), the Network tab shows a `GET` to `sr-client-cfg.amplitude.com` and, after you click around and switch tabs, a `200` from `api-sr.amplitude.com/sessions/v2/track`.
* In this folder, `npm run check:local` needs no account. `npm run verify` needs the full repo and harness keys.
