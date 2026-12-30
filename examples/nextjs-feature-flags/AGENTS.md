# Agent notes: nextjs-feature-flags

You are adding an Amplitude feature flag to an existing Next.js App Router app. Copy files, not this app. `README.md` has the full contents of each file and the reasons behind them.

## Port into an existing app

1. Install `@amplitude/unified@1.2.9` with `--save-exact`. If the app already has `@amplitude/analytics-browser`, stop and ask the user: this example's hook needs the Experiment client that `@amplitude/unified` includes. Never install both SDKs.
2. If the app already has `lib/amplitude.ts` from another example, add the `ready` promise and `amplitudeReady()` from this folder's copy and change nothing else in it. Otherwise copy `lib/amplitude.ts`, `lib/use-flag.ts` and `components/AnalyticsProvider.tsx` as they are. Each starts with a `// Copy to <path>` line naming its destination. If the app uses `src/`, put them under `src/`.
3. Wrap `children` in `<AnalyticsProvider>` in the root `app/layout.tsx`, unless an earlier example already did. Add the import and the wrap; change nothing else in the layout.
4. Get the API key and write `.env.local` exactly as `README.md` says under "If you're an AI agent". That section is the one source for key handling: never hardcode or invent a key, never overwrite an existing value. Add the name, with an empty value, to the app's env template if it has one. Flags use the same key; never add a deployment key variable.
5. Ask the user for the flag key and the one place it gates, and confirm before creating the flag (step 6 of that README section). Never change an existing flag's rollout.
6. In the component that branches, call `useFlag('<flag-key>')` and render the new path only when `ready` is true and `variant` is the variant key. Track the new path's events with names the user agrees on, in Title Case like `Express Checkout Clicked`.
7. Report every file you changed, the flag key, and the component it gates.
8. End your reply as that README section says: restart and verify steps, how to roll back with a 0% rollout, plus the manual key steps if the CLI path didn't finish.

## Do not

* Init inside `useEffect`, or call `initAll` anywhere but `lib/amplitude.ts`.
* Call `fetch()` or `start()` outside `lib/use-flag.ts`, or call `variant()` where the user doesn't see the branch. Reading a variant sends the exposure.
* Render the new flow before `ready` is true.
* Read the flag in a Server Component. The variant only exists in the browser.
* Roll back by removing testers. Set the rollout to 0%.
* Gate billing, auth or permissions on a client flag.
* Nest `serverZone` under `analytics`, or hardcode it. It goes at the top level of `initAll` and follows `NEXT_PUBLIC_AMPLITUDE_REGION`.
* Install packages that don't exist: `@amplitude/nextjs`, `@amplitude/analytics-nextjs`, `@amplitude/react`, `@amplitude/experiment-react-client`.

## Check your work

* With no key, the app runs, the console shows one `Amplitude is off` warning, and only the default flow renders.
* With a key, on `http://localhost:3000` (not `127.0.0.1`), the Network tab shows a `200` from `api.lab.amplitude.com/sdk/v2/vardata`, and with the flag on, a `$exposure` event in the next upload to `api2.amplitude.com`.
* In this folder, `npm run check:local` needs no account. `npm run verify` needs the full repo, harness keys and the sandbox flag.
