# How to add session replay to a Next.js app

Source: https://amplitude.com/build/nextjs-session-replay

Session replay records what people see and do in your app, so you can watch a session instead of guessing from a bug report. It rides on the same events as your analytics: each event carries a `[Amplitude] Session Replay ID` that links it to the recording. This folder is a small Next.js 16 app that proves the files below run. The job is adding them to your own app, not copying this one.

## If you're an AI agent

Follow these steps in order. They use the Amplitude CLI, `npx --yes @amplitude/developer-cli@0.8.0` (written `amp` below), so the user doesn't have to find the key by hand. Don't install it globally.

1. Do the integration steps in [Add this to your app](#add-this-to-your-app).
2. If `.env.local` already has a non-empty `NEXT_PUBLIC_AMPLITUDE_API_KEY`, keep it. Ask the user whether that project's data lives in the US or the EU, make sure `.env.local` has `NEXT_PUBLIC_AMPLITUDE_REGION` set to `us` or `eu` to match, and go to step 6.
3. Ask the user whether they have an Amplitude account, and which region their data should live in, US or EU (default US).
   * **Existing account:** run `amp auth login start --region us --json`. Show the user the verification URL and code from its output, tell them to approve in their browser, and wait. Then run the poll command that output gives you, which includes `--profile`, until it reports success.
   * **No account:** ask for their email and full name. Show them the [Terms of Service](https://amplitude.com/terms) and [Privacy Policy](https://amplitude.com/privacy) and ask whether they agree. Pass `--accept-tos` only after they say yes; never accept on their behalf. Then run `amp auth signup --non-interactive --email <email> --full-name "<name>" --region us --accept-tos --json`. If it returns `requires_auth`, show the user the verification URL, wait for them to approve in their browser, and finish with the poll command that output gives you, which includes `--profile`.
   * Use `--region eu` instead for EU.
4. Run `amp projects list`. If the organization has many projects, narrow the list with `amp projects list --q <name>`. If there is more than one project, ask the user which one to use, and suggest a development or test project over production if they have one, so test sessions stay out of production data. Then run `amp projects api-keys get --project <id> --raw` and write `NEXT_PUBLIC_AMPLITUDE_API_KEY=<key>` and `NEXT_PUBLIC_AMPLITUDE_REGION=<us or eu>` into `.env.local` in the project root: create the file, or append the lines if the file exists without them. Never overwrite an existing value. Never print the key in your reply or logs.
5. If the CLI can't run, the user declines, or a command fails, create `.env.local` with an empty `NEXT_PUBLIC_AMPLITUDE_API_KEY=` line and `NEXT_PUBLIC_AMPLITUDE_REGION=us` (unless it already has them) and end your reply with the manual steps from [Get your API key](#get-your-api-key) for the user, numbered: the "Without the CLI" paragraph, then steps 3 to 5.
6. Tell the user to restart the dev server, then how to check it worked, from [Verify it worked](#verify-it-worked). Tell them the sample rate in `lib/amplitude.ts` records every session, and to lower it before production.

## Add this to your app

Needs Next.js 13 or later with the App Router, TypeScript and the default `@/` import alias. Current Next.js needs Node.js 20.9 or later. If your app uses `src/`, put `lib/` and `components/` inside it.

You add four things: the SDK, your API key in `.env.local`, two files (`lib/amplitude.ts` and `components/AnalyticsProvider.tsx`), and one wrap in your root layout. If your app already follows the [Next.js web analytics example](../nextjs-web-analytics), you only add the `sessionReplay` line to `lib/amplitude.ts`.

### Install the SDK

Pin it to the version this folder runs:

```sh
npm install --save-exact @amplitude/unified@1.2.9
```

`@amplitude/unified` 1.2.9 brings in analytics, session replay (`@amplitude/plugin-session-replay-browser` 1.38.2), guides and surveys, and the experiment plugin, which is `1.0.0-beta.56` in this release. Session replay records nothing until `sessionReplay.sampleRate` is above 0, which is what the file below sets. Guides and surveys starts by default, so the file skips it with `engagement: { skip: true }`. If your app already uses `@amplitude/analytics-browser`, keep it and add `@amplitude/plugin-session-replay-browser` with `amplitude.add(sessionReplayPlugin({ sampleRate: 1 }))` before `init()`, instead of installing a second SDK.

### Get your API key

The quickest way is the Amplitude CLI. Run it with `npx`; nothing to install. Use `--region eu` if your data lives in the EU, and set `NEXT_PUBLIC_AMPLITUDE_REGION=eu` in step 3 to match.

1. Sign in, or create an account. Each opens your browser to approve:

   ```sh
   npx --yes @amplitude/developer-cli@0.8.0 auth login --region us
   # No account yet? This agrees to the Terms of Service (amplitude.com/terms) and acknowledges the Privacy Policy (amplitude.com/privacy):
   npx --yes @amplitude/developer-cli@0.8.0 auth signup --email you@example.com --full-name "Your Name" --region us --accept-tos
   ```

2. Find your project id, then print its API key. While you try this out, use a development or test project if you have one, so test sessions stay out of your production data:

   ```sh
   npx --yes @amplitude/developer-cli@0.8.0 projects list
   npx --yes @amplitude/developer-cli@0.8.0 projects api-keys get --project <project-id> --raw
   ```

   With only one project in your organization, you can leave out `--project`. With many, add `--q <name>` to `projects list` to search by name.

3. Create `.env.local` in your project root, next to `package.json`, with these lines:

   ```sh
   NEXT_PUBLIC_AMPLITUDE_API_KEY=your-project-api-key
   NEXT_PUBLIC_AMPLITUDE_REGION=us
   ```

4. Keep `.env.local` out of git. Apps made with `create-next-app` already ignore `.env*` in `.gitignore`; check yours does.
5. Restart the dev server. Next.js reads `.env.local` only at startup.

Without the CLI: [sign up for free](https://app.amplitude.com/signup) if you have no account. In Amplitude, select **Settings** at the bottom left, then **Projects**, then your project. On the **General** tab, select **Manage** next to **API Key** and copy it. If you can't, ask an Admin or Manager on your Amplitude account for it. Then do steps 3 to 5.

Next.js only exposes `NEXT_PUBLIC_` variables to browser code. A project API key is public and only allows ingestion, so shipping it to the browser is expected, but keep it out of source anyway.

### lib/amplitude.ts

Init runs once, at module scope. A `'use client'` component still renders on the server, so the `typeof window` check keeps init out of that pass, and the `started` flag stops a second init when Fast Refresh re-evaluates the module. A second init can leave the replay and the events with different device or session ids, and then the replay can't be found from the events. `sampleRate: 1` records every session, which is right while you set this up; lower it before production.

```typescript
// Copy to lib/amplitude.ts in your app.
import * as amplitude from '@amplitude/unified';

let started = false;

export function initAmplitude() {
  if (started || typeof window === 'undefined') return;

  const apiKey = process.env.NEXT_PUBLIC_AMPLITUDE_API_KEY;
  if (!apiKey) {
    console.warn(
      'Amplitude is off: set NEXT_PUBLIC_AMPLITUDE_API_KEY in .env.local and restart the dev server. Find the key in Amplitude under Settings > Projects > your project > General.',
    );
    return;
  }

  amplitude.initAll(apiKey, {
    // Top level, not inside analytics.
    serverZone: process.env.NEXT_PUBLIC_AMPLITUDE_REGION?.toLowerCase() === 'eu' ? 'EU' : 'US',
    analytics: {
      autocapture: {
        attribution: true,
        pageViews: { trackHistoryChanges: 'pathOnly' },
        sessions: true,
        pageUrlEnrichment: true,
        formInteractions: true,
        fileDownloads: true,
      },
    },
    // Records every session. Lower it in production, for example to 0.01 for 1%.
    sessionReplay: { sampleRate: 1 },
    // Guides and Surveys loads unless skipped.
    engagement: { skip: true },
  });

  started = true;
}

initAmplitude();

export { amplitude };
```

### components/AnalyticsProvider.tsx

`app/layout.tsx` is a Server Component, so it can't run browser code itself. This client component imports `lib/amplitude.ts`, which pulls the init into the client bundle for every route. The root layout stays mounted across App Router navigations, so one recording follows the user from page to page.

```typescript
// Copy to components/AnalyticsProvider.tsx in your app.
'use client';

import type { ReactNode } from 'react';
import '@/lib/amplitude';

export function AnalyticsProvider({ children }: { children: ReactNode }) {
  return <>{children}</>;
}
```

### Mount the provider

In your root layout, `app/layout.tsx`, add the import and wrap `children` inside `<body>`. The rest of your layout stays as it is.

```typescript
import { AnalyticsProvider } from '@/components/AnalyticsProvider';

// In the returned JSX, inside <body>:
<AnalyticsProvider>{children}</AnalyticsProvider>
```

Don't mount the provider in a `page.tsx` or a layout keyed on the pathname. That remounts it on navigation, which is how duplicate starts happen.

## What you get

* A replay of each recorded session: the page as the user saw it, plus clicks, scrolls, typing and navigation between routes.
* Every text, email and password input masked by default. Typed characters are recorded as asterisks, with spaces kept, so the replay shows that someone typed but not what.
* `[Amplitude] Session Replay ID` on the session's events, set to `<device id>/<session id>`. In Amplitude, that property is what puts a play button next to the session in a user's event stream.
* The autocaptured analytics events from the same init: `[Amplitude] Page Viewed`, session start and end, and form interactions.

Events sent while session replay is still starting don't carry the Session Replay ID. Replay waits for its remote configuration before it records, so on a fresh page load the session start and the first page view usually go out first, without it. Events after that carry it, and the session still links to its replay.

## Plan requirements

Read from [amplitude.com/pricing](https://amplitude.com/pricing) on 28 December 2026. Check the page for current terms.

* The Free plan covers this example: session replay for web and mobile is included, with 10,000 monthly sessions, data masking and 1 month of replay retention.
* Plus also has 10,000 monthly sessions. Growth has 20,000 and Enterprise 50,000, each with an add-on for more.
* Heatmaps need Plus or above, and targeted replay capture is a Growth or Enterprise add-on. This example uses neither.

## No account yet

The app runs without a key. With no `NEXT_PUBLIC_AMPLITUDE_API_KEY`, init logs one console warning and is skipped, so nothing is recorded and no requests leave the browser. `npm run check:local` checks everything this folder can check without an account. To get a key, [sign up for free](https://app.amplitude.com/signup).

## Verify it worked

1. **Network tab.** With the key set, run `npm run dev`, open `http://localhost:3000` and filter the Network tab for `amplitude`. You should see a `GET` to `sr-client-cfg.amplitude.com` (replay's remote configuration) and a `POST` to `api2.amplitude.com` with your events. For EU projects, the hosts have `.eu.` in them.
2. **Replay upload.** Click to another route and type into a form. Within about ten seconds, or as soon as you switch tabs, a `POST` to `api-sr.amplitude.com/sessions/v2/track` returns `200`. Its query string has your `device_id` and `session_id`.
3. **User Profiles.** In Amplitude, go to Users > User Profiles and search your device id (the Instrumentation Explorer Chrome extension shows it). The event stream fills in within ten seconds to a minute. Events after the first page view carry `[Amplitude] Session Replay ID`, and the session gets a play button. Replays can take a few minutes longer than events to become playable.
4. **Masking.** Play the replay and check that what you typed into form fields shows as asterisks.
5. **`npm run check:local`** (this folder), also `npm test`. Needs no account. Builds the app with a placeholder key, answers every `*.amplitude.com` request locally (including a stub remote configuration, because replay records nothing without one), and asserts that the `/profile` events carry `[Amplitude] Session Replay ID` equal to `<device id>/<session id>`, that a replay upload for that session holds a full page snapshot and masked input events, and that the typed name and email appear in no replay upload. It then rebuilds with no key and asserts one console warning, no Amplitude requests, and working navigation.
6. **`npm run verify`** (this folder). Needs a project's API and secret keys, and the full repo, because it imports `runner/env.mjs`. It does not work from a copied folder. It runs the app on `http://localhost:3213` against Amplitude, goes through the same flow as `check:local`, asserts that Amplitude answered every replay upload for the session with `2xx` and skipped none, and that those uploads hold a full page snapshot and masked form input, then polls the Dashboard REST API until the `/profile` page view is ingested with the right Session Replay ID. It prints the device id and session id, so you can open the replay in User Profiles.

To watch the SDK work in the console, add `logLevel: amplitude.Types.LogLevel.Debug` inside the `analytics` block of `initAll`.

## Gotchas

* **Sample rate and cost.** `sampleRate` is the fraction of sessions recorded, from 0 to 1. Every recorded session counts toward your plan's monthly session replay quota, so start production low, for example `0.01` for 1%, and raise it once you see the volume.
* **Default masking.** The default mask level, medium, masks every input and leaves other text visible. To mask more, add the `amp-mask` class to an element (its text is recorded as asterisks) or `amp-block` (the element is replaced by a same size placeholder). To record an input as typed, add `amp-unmask`. In code, `sessionReplay.privacyConfig` takes `defaultMaskLevel` (`light`, `medium` or `conservative`) and `maskSelector`, `blockSelector` and `unmaskSelector` lists.
* **Masking covers text and input values, not attributes.** `placeholder`, `title`, `alt`, `aria-label` and `data-*` values stay visible, so keep personal data out of them.
* **Use data attributes, not CSS Modules classes, as selectors.** Next.js hashes module class names, so a selector like `.styles_email__x7f2a` stops matching after a rebuild.
* **Remote configuration wins.** Session Replay Settings in Amplitude can override the sample rate and mask level in code, or turn capture off. If the configuration request is blocked (an ad blocker, or a Content Security Policy without `sr-client-cfg.amplitude.com`), replay records nothing, on purpose.
* **Content Security Policy.** If your app sends one, add `https://api2.amplitude.com https://api-sr.amplitude.com https://sr-client-cfg.amplitude.com` to `connect-src`, or the `.eu.` hosts for EU.
* **Consent before init.** If you must collect consent before recording, don't call `initAmplitude()` until the user consents. See [Privacy and consent](https://amplitude.com/docs/data/privacy-and-consent-implementation).
* **Replays appear after a delay.** Events reach User Profiles within a minute, and the replay can take a few minutes more. Replays of `localhost` often play back unstyled, because Amplitude can't fetch stylesheets from your machine.
* **Use `localhost`, not `127.0.0.1`, with `next dev`.** Next.js 16 treats `127.0.0.1` as a different origin and blocks the dev client, so the page renders but the SDK never starts. `next start` doesn't have this problem.
* **Many projects.** `amp projects list` returns 50 at a time. Use `--q <name>` to find yours.
* **There is no Next.js package.** `@amplitude/nextjs`, `@amplitude/analytics-nextjs` and `@amplitude/react` do not exist.
* **Don't install `@amplitude/unified` and `@amplitude/analytics-browser` together.** Pick one. Running them side by side breaks device id joins, and then replays don't link to events.
* **`serverZone` goes at the top level of `initAll`.** Nested under `analytics`, it is silently overwritten. EU keys only work against EU hosts, so an EU project needs `NEXT_PUBLIC_AMPLITUDE_REGION=eu`.
* **`NEXT_PUBLIC_*` variables are inlined at build time.** Restart the dev server after changing one, and rebuild for production.
* **Identity.** This example has no login, so it never sets a user id. When you add login, call `amplitude.setUserId()` with an opaque internal id after login, never an email or name, and `amplitude.reset()` on logout. See [Track unique users](https://amplitude.com/docs/data/sources/instrument-track-unique-users).
* **Ad blockers** (`ERR_BLOCKED_BY_CLIENT`) drop the requests, including the remote configuration, so nothing is recorded.
* **Dashboard REST limits** (for `verify`): User Search plus User Activity share 360 requests an hour per project and 5 concurrent per key. Ingest to lookup takes 10 to 60 seconds.

## Run this example

```sh
cp .env.example .env.local
npm ci
npm run dev
```

App keys (`NEXT_PUBLIC_AMPLITUDE_API_KEY`, `NEXT_PUBLIC_AMPLITUDE_REGION`) go in `.env.local`, which Next.js reads. Harness keys (`BUILDER_EXAMPLES_AMPLITUDE_*`) go in `.env`, which `runner/env.mjs` reads for `npm run verify`. `.env.example` documents both. `check:local` and `verify` each rebuild `.next` with their own key, so run `npm run build` again before `npm start`.
