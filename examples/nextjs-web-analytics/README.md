# How to add web analytics to a Next.js app

Source: https://amplitude.com/build/nextjs-web-analytics

Every App Router navigation becomes a page view, every visit carries its UTM and referrer data, and sessions feed bounce rate and session length. This folder is a small Next.js 16 app that proves the files below run. The job is adding them to your own app, not copying this one.

## If you're an AI agent

Follow these steps in order. They use the Amplitude CLI, `npx --yes @amplitude/developer-cli@0.8.0` (written `amp` below), so the user doesn't have to find the key by hand. Don't install it globally.

1. Do the integration steps in [Add this to your app](#add-this-to-your-app).
2. If `.env.local` already has a non-empty `NEXT_PUBLIC_AMPLITUDE_API_KEY`, keep it. Ask the user whether that project's data lives in the US or the EU, make sure `.env.local` has `NEXT_PUBLIC_AMPLITUDE_REGION` set to `us` or `eu` to match, and go to step 6.
3. Ask the user whether they have an Amplitude account, and which region their data should live in, US or EU (default US).
   * **Existing account:** run `amp auth login start --region us --json`. Show the user the verification URL and code from its output, tell them to approve in their browser, and wait. Then run the poll command that output gives you, which includes `--profile`, until it reports success.
   * **No account:** ask for their email and full name. Show them the [Terms of Service](https://amplitude.com/terms) and [Privacy Policy](https://amplitude.com/privacy) and ask whether they agree. Pass `--accept-tos` only after they say yes; never accept on their behalf. Then run `amp auth signup --non-interactive --email <email> --full-name "<name>" --region us --accept-tos --json`. If it returns `requires_auth`, show the user the verification URL, wait for them to approve in their browser, and finish with the poll command that output gives you, which includes `--profile`.
   * Use `--region eu` instead for EU.
4. Run `amp projects list`. If there is more than one project, ask the user which one to use, and suggest a development or test project over production if they have one, so test events stay out of production data. Then run `amp projects api-keys get --project <id> --raw` and write `NEXT_PUBLIC_AMPLITUDE_API_KEY=<key>` and `NEXT_PUBLIC_AMPLITUDE_REGION=<us or eu>` into `.env.local` in the project root: create the file, or append the lines if the file exists without them. Never overwrite an existing value. Never print the key in your reply or logs.
5. If the CLI can't run, the user declines, or a command fails, create `.env.local` with an empty `NEXT_PUBLIC_AMPLITUDE_API_KEY=` line and `NEXT_PUBLIC_AMPLITUDE_REGION=us` (unless it already has them) and end your reply with the manual steps from [Get your API key](#get-your-api-key) for the user, numbered: the "Without the CLI" paragraph, then steps 3 to 5.
6. Tell the user to restart the dev server, then how to check it worked, from [Verify it worked](#verify-it-worked).

## Add this to your app

Needs Next.js 13 or later with the App Router, TypeScript and the default `@/` import alias. Current Next.js needs Node.js 20.9 or later. If your app uses `src/`, put `lib/` and `components/` inside it.

You add four things: the SDK, your API key in `.env.local`, two files (`lib/amplitude.ts` and `components/AnalyticsProvider.tsx`), and one wrap in your root layout. If campaign links land on a redirect, also read [If your app redirects](#if-your-app-redirects).

### Install the SDK

Pin it to the version this folder runs:

```sh
npm install --save-exact @amplitude/unified@1.2.9
```

`@amplitude/unified` 1.2.9 also brings in session replay, guides and surveys, and the experiment plugin, which is `1.0.0-beta.56` in this release. Session replay records nothing until you set `sessionReplay.sampleRate` above 0, and these files don't. Guides and surveys starts by default, so the files skip it with `engagement: { skip: true }`. If you only want analytics, `@amplitude/analytics-browser` takes the same `autocapture` options, passed to `init()` instead of inside `initAll()`.

### Get your API key

The quickest way is the Amplitude CLI. Run it with `npx`; nothing to install. Use `--region eu` if your data lives in the EU, and set `NEXT_PUBLIC_AMPLITUDE_REGION=eu` in step 3 to match.

1. Sign in, or create an account. Each opens your browser to approve:
   ```sh
    npx --yes @amplitude/developer-cli@0.8.0 auth login --region us
    # No account yet? This agrees to the Terms of Service (amplitude.com/terms) and acknowledges the Privacy Policy (amplitude.com/privacy):
    npx --yes @amplitude/developer-cli@0.8.0 auth signup --email you@example.com --full-name "Your Name" --region us --accept-tos
   ```
2. Find your project id, then print its API key. While you try this out, use a development or test project if you have one, so test events stay out of your production data:
   ```sh
    npx --yes @amplitude/developer-cli@0.8.0 projects list
    npx --yes @amplitude/developer-cli@0.8.0 projects api-keys get --project <project-id> --raw
   ```

    With only one project in your organization, you can leave out `--project`.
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

Init runs once, at module scope. A `'use client'` component still renders on the server, so the `typeof window` check keeps init out of that pass, and the `started` flag stops a second init when Fast Refresh re-evaluates the module. It is not in a `useEffect` because attribution reads the landing URL at init, and an effect runs after hydration, by which point client code may already have called `router.replace` and stripped the query string. `trackHistoryChanges: 'pathOnly'` sends a page view when the path changes, not when only the query string changes.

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
    // Guides and Surveys loads unless skipped.
    engagement: { skip: true },
  });

  started = true;
}

initAmplitude();

export { amplitude };
```

### components/AnalyticsProvider.tsx

`app/layout.tsx` is a Server Component, so it can't run browser code itself. This client component imports `lib/amplitude.ts`, which pulls the init into the client bundle for every route.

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

Don't add a `useEffect` on `usePathname()` that calls `track('Page Viewed')`. Autocapture already sends one per navigation, and a second, differently named page view is not the one Marketing Analytics reads.

On Next.js 15.3 or later, `instrumentation-client.ts` can call `initAmplitude()` in one file with no provider. This folder uses the provider because it works from Next.js 13.

## If your app redirects

The SDK can only record campaign data that's in the URL when the page loads. `new URL('/landing', request.url)` keeps the host but discards the query string, so the visit is filed under Direct. On redirects that campaign links pass through, copy the campaign params you track onto the new URL, and nothing else. Don't clone `request.nextUrl`: that forwards every param, and any other values in the query string end up on a page where analytics records the full URL.

Leave OAuth callbacks and other auth redirects as they are. Their query strings carry codes and state that must not reach a tracked page.

This folder's `proxy.ts` shows the rule on a `/go` to `/landing` redirect. It is an illustration, not a file to copy: change your own campaign redirects the same way.

```typescript
// Illustration, not a file to copy: forward campaign params on your own campaign redirects. On Next.js 13 to 15 the file is middleware.ts and the function is middleware.
import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';

// Only the params you track. Anything else in the query string stays behind.
const CAMPAIGN_PARAMS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content', 'gclid', 'fbclid'];

export function proxy(request: NextRequest) {
  if (request.nextUrl.pathname === '/go') {
    const url = new URL('/landing', request.url);
    for (const name of CAMPAIGN_PARAMS) {
      const value = request.nextUrl.searchParams.get(name);
      if (value) url.searchParams.set(name, value);
    }
    return NextResponse.redirect(url);
  }

  return NextResponse.next();
}

export const config = {
  matcher: ['/go'],
};
```

On Next.js 13 to 15, the file is `middleware.ts` and the function is `middleware`. Next.js 16 renamed both.

## What you get

* `[Amplitude] Page Viewed` on first load and whenever the path changes inside the app, which covers `<Link>` clicks and `router.push`. Each carries `[Amplitude] Page Path`, `[Amplitude] Page Title`, `[Amplitude] Page URL` and `[Amplitude] Page Counter`.
* `[Amplitude] Start Session` and `[Amplitude] End Session`, which feed bounce rate and session length.
* `utm_source`, `utm_medium`, `utm_campaign`, `referrer` and click ids, stored as event properties on every event and as user properties, including first touch `initial_utm_source`. `proxy.ts` forwards them through the redirect.
* Current and previous page properties on every event (`pageUrlEnrichment`), plus form interaction and file download events.

In Amplitude, these feed **Marketing Analytics**: Traffic by Channel, Traffic by Campaign, Page Engagement and Conversion. Opening Data > Properties > Channels creates `[Amplitude] Default Channels`, which maps UTMs and referrers into channels. Configuring Marketing Analytics needs the Admin or Manager role. See [Out-of-the-box Marketing Analytics](https://amplitude.com/docs/analytics/ootb-marketing-analytics).

## Plan requirements

Read from [amplitude.com/pricing](https://amplitude.com/pricing) on 1 December 2026. Check the page for current terms.

* The Free plan covers this example: 2M events a month, with product and web analytics and autocapture included.
* Campaign reporting on Free is listed as 2 channel views.
* Heatmaps need Plus or above. This example does not use them.

## No account yet

The app runs without a key. With no `NEXT_PUBLIC_AMPLITUDE_API_KEY`, init logs a console warning and is skipped, so no requests leave the browser. `npm run check:local` checks everything this folder can check without an account. To get a key, [sign up for free](https://app.amplitude.com/signup).

## Verify it worked

1. **Network tab.** With the key set, run `npm run dev`, open any page and filter the Network tab for `api2.amplitude.com` (`api.eu.amplitude.com` for EU). You should see a `POST` returning `200`. The SDK compresses request bodies of 2 KB or more, so read the events with the Instrumentation Explorer Chrome extension, which also shows your `device_id`.
2. **Another route.** Click a link to a different route. Another `POST` goes out with an `[Amplitude] Page Viewed` for the new path.
3. **User Profiles.** In Amplitude, go to Users > User Profiles and search your device id. Within ten seconds to a minute the stream shows `[Amplitude] Start Session` and one `[Amplitude] Page Viewed` per route you opened.
4. **Campaign links.** Open a URL with `?utm_source=test` that passes through one of your campaign redirects. The final URL still has the UTMs, and its page view carries `utm_source` in its event properties. In this folder, click the campaign link on `/`: you land on `/landing` with all three `utm_` parameters, and its page view carries `utm_source: newsletter`. If they're gone, check `proxy.ts`.
5. `npm run check:local` (this folder), also `npm test`. Needs no account. Builds the app with a placeholder key, answers every `*.amplitude.com` request locally, and asserts the page views for `/` and `/landing`, a session start, the UTMs on the landing page view, and one device id and session id across all events.
6. `npm run verify` (this folder). Needs a project's API and secret keys, and the full repo, because it imports `runner/env.mjs`. It does not work from a copied folder. It runs the app against Amplitude, waits for Amplitude to accept the upload carrying each page view, reads the device id off the events the browser sent, and polls the Dashboard REST API until page views for `/` and `/landing`, with `utm_source: newsletter` on the landing one, and a session start for that device are ingested.

To watch payloads in the console, add `logLevel: amplitude.Types.LogLevel.Debug` inside the `analytics` block of `initAll`.

## Gotchas

* **There is no Next.js package.** `@amplitude/nextjs`, `@amplitude/analytics-nextjs` and `@amplitude/react` do not exist.
* **Don't install** `@amplitude/unified` **and** `@amplitude/analytics-browser` **together.** Pick one. Running them side by side breaks device id joins.
* `serverZone` **goes at the top level of** `initAll`**.** Nested under `analytics`, it is silently overwritten. EU keys only work against EU hosts, so an EU project needs `NEXT_PUBLIC_AMPLITUDE_REGION=eu`.
* `NEXT_PUBLIC_`* **variables are inlined at build time.** Restart the dev server after changing one, and rebuild for production. A missing prefix means no requests at all.
* `proxy.ts` **is** `middleware.ts` **before Next.js 16.** Next.js 16 prints a deprecation warning for `middleware.ts`.
* **Page views.** `trackHistoryChanges: 'all'`, the default, logs a page view per query change, so a list that writes `?sort=` to the URL inflates page views. A manual page view hook next to autocapture doubles them.
* `sessionReplay.sampleRate` **defaults to 0**, which records nothing. The remote project setting can override code.
* **Remote configuration overrides local autocapture settings.** If page views stop, check Data > Settings > Autocapture in Amplitude.
* **Identity.** This example has no login, so it never sets a user id. When you add login, call `amplitude.setUserId()` with an opaque internal id after login, never an email or name, and `amplitude.reset()` on logout. See [Track unique users](https://amplitude.com/docs/data/sources/instrument-track-unique-users).
* **Privacy and consent.** Page views and page URL enrichment record the full URL, so keep personal data such as emails and tokens out of paths and query strings. If you must collect consent before tracking, don't call `initAmplitude()` until the user consents, or init with `optOut: true` inside `analytics` and call `amplitude.setOptOut(false)` after consent. See [Privacy and consent](https://amplitude.com/docs/data/privacy-and-consent-implementation).
* **Ad blockers** (`ERR_BLOCKED_BY_CLIENT`) drop the requests. A [proxy on your own domain](https://amplitude.com/docs/analytics/domain-proxy) needs both `serverUrl` and `remoteConfig.serverUrl` pointed at it.
* **Dashboard REST limits** (for `verify`): User Search plus User Activity share 360 requests an hour per project and 5 concurrent per key. Ingest to lookup takes 10 to 60 seconds.

## Run this example

```sh
cp .env.example .env.local
npm ci
npm run dev
```

App keys (`NEXT_PUBLIC_AMPLITUDE_API_KEY`, `NEXT_PUBLIC_AMPLITUDE_REGION`) go in `.env.local`, which Next.js reads. Harness keys (`BUILDER_EXAMPLES_AMPLITUDE_*`) go in `.env`, which `runner/env.mjs` reads for `npm run verify`. `.env.example` documents both. `check:local` and `verify` each rebuild `.next` with their own key, so run `npm run build` again before `npm start`.
