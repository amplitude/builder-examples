# How to add web analytics to a React app

Source: https://amplitude.com/build/react-web-analytics

Every React Router pathname navigation becomes a page view, every visit carries its UTM and referrer data, and sessions feed bounce rate and session length. This folder is a small Vite and React app that proves the files below run. Copy the integration files into your existing app.

## If you're an AI agent

Follow these steps in order. They use the Amplitude CLI, `npx --yes @amplitude/developer-cli@0.8.0` (written `amp` below), so the user doesn't have to find the key by hand. Don't install it globally.

1. Do the integration steps in [Add this to your app](#add-this-to-your-app).
2. If `.env.local` already has a non-empty `VITE_AMPLITUDE_API_KEY`, keep it. Ask the user whether that project's data lives in the US or the EU, make sure `.env.local` has `VITE_AMPLITUDE_REGION` set to `us` or `eu` to match, and go to step 6.
3. Ask the user whether they have an Amplitude account, and which region their data should live in, US or EU (default US).
   * **Existing account:** run `amp auth login start --region us --json`. Show the user the verification URL and code from its output, tell them to approve in their browser, and wait. Then run the poll command that output gives you, which includes `--profile`, until it reports success.
   * **No account:** ask for their email and full name. Show them the [Terms of Service](https://amplitude.com/terms) and [Privacy Policy](https://amplitude.com/privacy) and ask whether they agree. Pass `--accept-tos` only after they say yes; never accept on their behalf. Then run `amp auth signup --non-interactive --email <email> --full-name "<name>" --region us --accept-tos --json`. If it returns `requires_auth`, show the user the verification URL, wait for them to approve in their browser, and finish with the poll command that output gives you, which includes `--profile`.
   * Use `--region eu` instead for EU.
4. Run `amp projects list`. If there is more than one project, ask the user which one to use, and suggest a development or test project over production if they have one, so test events stay out of production data. Then run `amp projects api-keys get --project <id> --raw` and write `VITE_AMPLITUDE_API_KEY=<key>` and `VITE_AMPLITUDE_REGION=<us or eu>` into `.env.local` in the project root: create the file, or append the lines if the file exists without them. Never overwrite an existing value. Never print the key in your reply or logs.
5. If the CLI can't run, the user declines, or a command fails, create `.env.local` with an empty `VITE_AMPLITUDE_API_KEY=` line and `VITE_AMPLITUDE_REGION=us` (unless it already has them) and end your reply with the manual steps from [Get your API key](#get-your-api-key) for the user, numbered: the "Without the CLI" paragraph, then steps 3 to 5.
6. Tell the user to restart the dev server, then how to check it worked, from [Verify it worked](#verify-it-worked).

## Add this to your app

Needs React 18 or later, TypeScript, Vite and React Router with BrowserRouter. This example runs on Node.js 20.19 or later in the Node 20 line, or 22.12 or later.

### Install the SDK

```sh
npm install --save-exact @amplitude/unified@1.2.9
```

Unified 1.2.9 includes the experiment plugin at 1.0.0-beta.56, Session Replay and Guides and Surveys. This integration skips Guides and Surveys and does not set a replay sample rate. Replay defaults to zero locally; remote project settings can override local settings. If you already use analytics-browser, keep it and pass these autocapture options to its init() instead. Do not install both packages.

### Get your API key

Use the pinned CLI with `--region eu` for an EU project:

1. Run `npx --yes @amplitude/developer-cli@0.8.0 auth login --region us`. To create an account instead, review the [Terms of Service](https://amplitude.com/terms) and [Privacy Policy](https://amplitude.com/privacy) first. Only after agreeing, run `npx --yes @amplitude/developer-cli@0.8.0 auth signup --email you@example.com --full-name "Your Name" --region us --accept-tos`.
2. Run `npx --yes @amplitude/developer-cli@0.8.0 projects list`, then retrieve your chosen development project's key with `npx --yes @amplitude/developer-cli@0.8.0 projects api-keys get --project <project-id> --raw`. Agents must capture the result directly into the env file without displaying it in logs or replies.
3. Add `VITE_AMPLITUDE_API_KEY=your-project-api-key` and `VITE_AMPLITUDE_REGION=us` to `.env.local` next to package.json. Preserve existing values. Use `eu` for EU.
4. Keep `.env.local` out of git. Add it to your app's .gitignore if needed.
5. Restart the dev server; production builds must be rebuilt.

Without the CLI: [sign up for free](https://app.amplitude.com/signup) if needed. In Amplitude choose Settings > Projects > your project > General > Manage next to API Key. Ask an Admin or Manager if unavailable. Then follow steps 3 to 5.

Vite exposes only variables prefixed with VITE_ through import.meta.env. The project API key is public and permits ingestion; the Secret Key must never enter browser env variables.

### src/lib/amplitude.ts

Init runs at module scope before React Router renders, while campaign parameters are still in the landing URL. The started guard prevents another call from initializing twice. Keep init out of useEffect, including under StrictMode. The missing-key guard warns once and sends nothing.

```typescript
// Copy to src/lib/amplitude.ts in your app.
import * as amplitude from '@amplitude/unified';

let started = false;
let warned = false;

export function initAmplitude() {
  if (started || typeof window === 'undefined') return;

  const apiKey = import.meta.env.VITE_AMPLITUDE_API_KEY;
  if (!apiKey) {
    if (!warned) {
      console.warn('Amplitude is off: set VITE_AMPLITUDE_API_KEY in .env.local and restart the dev server. Find the key under Settings > Projects > your project > General.');
      warned = true;
    }
    return;
  }

  amplitude.initAll(apiKey, {
    // Top level, not inside analytics.
    serverZone: import.meta.env.VITE_AMPLITUDE_REGION?.toLowerCase() === 'eu' ? 'EU' : 'US',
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

Import it first in your existing `src/main.tsx`, before createRoot runs:

```typescript
import './lib/amplitude';
```

Keep your existing StrictMode and BrowserRouter. No provider is needed in a Vite SPA. Ensure tsconfig has `"types": ["vite/client"]`, or use your existing vite-env.d.ts reference.

### src/routing/CampaignRedirect.tsx

Use this only for old campaign URLs that redirect to another page in your app. It forwards the campaign parameters you track and drops unrelated query parameters and hashes. Set `to` to an internal pathname, without its own query or hash.

```typescript
// Copy to src/routing/CampaignRedirect.tsx in your app.
import { Navigate, useLocation } from 'react-router-dom';

const CAMPAIGN_PARAMS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content', 'gclid', 'fbclid'];

// Use only on campaign redirects, never OAuth callbacks or other auth redirects.
export function CampaignRedirect({ to }: { to: string }) {
  const { search } = useLocation();
  const incoming = new URLSearchParams(search);
  const campaign = new URLSearchParams();
  for (const name of CAMPAIGN_PARAMS) {
    const value = incoming.get(name);
    if (value) campaign.set(name, value);
  }
  return <Navigate to={{ pathname: to, search: campaign.toString(), hash: '' }} replace />;
}
```

Add the route to your existing Routes tree:

```tsx
import { CampaignRedirect } from './routing/CampaignRedirect';

<Route path="/go" element={<CampaignRedirect to="/landing" />} />
```

Audit campaign redirects implemented with Navigate, navigate or loader redirect too. Preserve only the campaign parameters they need. Leave OAuth callbacks and other auth redirects unchanged: codes, state and tokens must not reach a tracked page. URLs containing private data must be cleaned before the SDK initializes; this helper cannot erase an earlier page view of the original URL.

## What you get

* `[Amplitude] Page Viewed` on first load and each pathname change, with page path, title, URL and counter properties. Query-only changes do not add views.
* Automatic session start and end events for bounce rate and session length.
* UTMs, referrer and click IDs as event and user properties, including initial attribution.
* Page URL enrichment, form interactions and file downloads. No custom tracking calls or login is added.

These feed Traffic by Channel, Traffic by Campaign, Page Engagement and Conversion in Marketing Analytics. Opening Data > Properties > Channels creates the default channel classifier. Configuring Marketing Analytics needs an Admin or Manager. See [Marketing Analytics](https://amplitude.com/docs/analytics/ootb-marketing-analytics).

## Plan requirements

Checked [amplitude.com/pricing](https://amplitude.com/pricing) on 10 December 2026. Free includes 2M events a month, product and web analytics, and autocapture. Campaign reporting lists two channel views on Free. Heatmaps need Plus or above and are not used here. Check pricing for current terms.

## No account yet

The app runs with an empty VITE_AMPLITUDE_API_KEY, logs one clear warning and sends no Amplitude requests. Run `npm run check:local` to check it without an account. The local check uses a synthetic key in its other pass and answers all Amplitude requests locally.

## Verify it worked

1. With a key, open the app and filter Network for api2.amplitude.com (api.eu.amplitude.com for EU). Expect a 200 POST. The Instrumentation Explorer extension can decode compressed payloads and show your device id.
2. Click the campaign link. The final /landing URL keeps the UTMs; its page view carries utm_source newsletter, utm_medium email and utm_campaign launch. Changing the sort order adds no page view.
3. In Users > User Profiles, search your device id. Within ten seconds to a minute, look for the page views and session start.
4. Run `npm run check:local` (also `npm test`). It needs no account and checks both missing-key behavior and synthetic payloads, one device and positive session id, query-only navigation and zero escaped requests.
5. Run `npm run verify` with sandbox API and Secret Keys in the root .env or the example .env. It needs the full repo because it imports runner/env.mjs. It waits for accepted uploads, then polls Dashboard REST to confirm both page views, campaign attribution and session start for the captured device id. It never sets a user id just for verification.

## Gotchas

* There is no @amplitude/react package. Do not install Unified beside analytics-browser or initialize another client.
* serverZone belongs at the top level of initAll. Set VITE_AMPLITUDE_REGION=eu for an EU project; EU keys only work on EU hosts.
* VITE_ values are inlined at build time. Restart dev after changing .env.local and rebuild production bundles.
* pathOnly is for BrowserRouter. HashRouter keeps the same pathname; use pageViews: true for hash routes and break down by `[Amplitude] Page Location` (the full URL); `[Amplitude] Page URL` strips the query. Do not add a manual useLocation page view effect alongside autocapture.
* Remote autocapture and replay settings can override code. Check project settings if collection differs.
* This example has no login. After login in your app, set an opaque internal user id, never email or name. Call amplitude.reset() on logout. IDs need at least five characters; do not use null or unknown placeholders.
* Obtain required consent before calling initAmplitude. Remove the module's final initAmplitude() call and invoke it after consent where necessary. Preserve your existing consent and opt-out controls.
* Page views and enrichment capture full URLs. Keep personal data, emails and tokens out of paths, queries and hashes, including initial URLs.
* Ad blockers can drop requests. A proxy needs both analytics serverUrl and remoteConfig.serverUrl configured; see [domain proxy](https://amplitude.com/docs/analytics/domain-proxy).
* Dashboard REST User Search and User Activity share 360 requests an hour per project and five concurrent requests per key. Ingestion lookup usually takes ten to sixty seconds.

## Run this example

```sh
cp .env.example .env.local
npm ci
npm run dev
```

App keys go in .env.local. Harness keys go in .env and are read only by runner/env.mjs for verify. Environment values take precedence. Never put a Secret Key in a VITE_ variable. The local check and verify rebuild dist with their own key, so rebuild before previewing with your own configuration. Nothing is deployed.
