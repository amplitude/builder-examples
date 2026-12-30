# How to add feature flags to a Next.js app

Source: https://amplitude.com/build/nextjs-feature-flags

A feature flag lets you ship a new flow turned off, turn it on for some or all users from Amplitude, and turn it off again without a deploy. Here one flag, `new-checkout-flow`, decides whether the cart shows an Express checkout button. The Experiment client inside `@amplitude/unified` reads the flag with the same identity as your analytics, so the exposure and the events that follow belong to the same user. This folder is a small Next.js 16 app that proves the files below run. The job is adding them to your own app, not copying this one.

## If you're an AI agent

Follow these steps in order. They use the Amplitude CLI, `npx --yes @amplitude/developer-cli@0.8.0` (written `amp` below), so the user doesn't have to find the key by hand. Don't install it globally.

1. Do the integration steps in [Add this to your app](#add-this-to-your-app).
2. If `.env.local` already has a non-empty `NEXT_PUBLIC_AMPLITUDE_API_KEY`, keep it. Ask the user whether that project's data lives in the US or the EU, make sure `.env.local` has `NEXT_PUBLIC_AMPLITUDE_REGION` set to `us` or `eu` to match, and go to step 6.
3. Ask the user whether they have an Amplitude account, and which region their data should live in, US or EU (default US).
   * **Existing account:** run `amp auth login start --region us --json`. Show the user the verification URL and code from its output, tell them to approve in their browser, and wait. Then run the poll command that output gives you, which includes `--profile`, until it reports success.
   * **No account:** ask for their email and full name. Show them the [Terms of Service](https://amplitude.com/terms) and [Privacy Policy](https://amplitude.com/privacy) and ask whether they agree. Pass `--accept-tos` only after they say yes; never accept on their behalf. Then run `amp auth signup --non-interactive --email <email> --full-name "<name>" --region us --accept-tos --json`. If it returns `requires_auth`, show the user the verification URL, wait for them to approve in their browser, and finish with the poll command that output gives you, which includes `--profile`.
   * Use `--region eu` instead for EU.
4. Run `amp projects list`. If the organization has many projects, narrow the list with `amp projects list --q <name>`. If there is more than one project, ask the user which one to use, and suggest a development or test project over production if they have one. Then run `amp projects api-keys get --project <id> --raw` and write `NEXT_PUBLIC_AMPLITUDE_API_KEY=<key>` and `NEXT_PUBLIC_AMPLITUDE_REGION=<us or eu>` into `.env.local` in the project root: create the file, or append the lines if the file exists without them. Never overwrite an existing value. Never print the key in your reply or logs.
5. If the CLI can't run, the user declines, or a command fails, create `.env.local` with an empty `NEXT_PUBLIC_AMPLITUDE_API_KEY=` line and `NEXT_PUBLIC_AMPLITUDE_REGION=us` (unless it already has them) and end your reply with the manual steps from [Get your API key](#get-your-api-key) for the user, numbered: the "Without the CLI" paragraph, then steps 3 to 5.
6. The flag has to exist in Amplitude. Creating one changes the user's project, so ask first. If they agree, run `amp flags create --project <id> --key <flag-key> --name "<name>" --evaluation-mode remote --variants '[{"key":"on"}]' --rollout-percentage 100`, then tell them to open the flag in Amplitude and check it is active and its deployment is the project API key. If they decline or the command fails, give them the steps in [Create the flag](#create-the-flag).
7. Tell the user to restart the dev server, then how to check it worked, from [Verify it worked](#verify-it-worked), and how to roll back from [Roll back](#roll-back).

## Add this to your app

Needs Next.js 13 or later with the App Router, TypeScript and the default `@/` import alias. Current Next.js needs Node.js 20.9 or later. If your app uses `src/`, put `lib/` and `components/` inside it.

You add five things: the SDK, your API key in `.env.local`, a flag in Amplitude, three files (`lib/amplitude.ts`, `lib/use-flag.ts` and `components/AnalyticsProvider.tsx`), and one wrap in your root layout. Then each place that branches calls `useFlag`.

### Install the SDK

Pin it to the version this folder runs:

```sh
npm install --save-exact @amplitude/unified@1.2.9
```

`@amplitude/unified` 1.2.9 brings in analytics, the Experiment client (`@amplitude/experiment-js-client` 1.24.0, through the experiment plugin `1.0.0-beta.56`), session replay, and guides and surveys. Session replay records nothing until you set `sessionReplay.sampleRate` above 0, and these files don't. Guides and surveys starts by default, so the files skip it with `engagement: { skip: true }`.

### Get your API key

The quickest way is the Amplitude CLI. Run it with `npx`; nothing to install. Use `--region eu` if your data lives in the EU, and set `NEXT_PUBLIC_AMPLITUDE_REGION=eu` in step 3 to match.

1. Sign in, or create an account. Each opens your browser to approve:

   ```sh
   npx --yes @amplitude/developer-cli@0.8.0 auth login --region us
   # No account yet? This agrees to the Terms of Service (amplitude.com/terms) and acknowledges the Privacy Policy (amplitude.com/privacy):
   npx --yes @amplitude/developer-cli@0.8.0 auth signup --email you@example.com --full-name "Your Name" --region us --accept-tos
   ```

2. Find your project id, then print its API key. While you try this out, use a development or test project if you have one:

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

Next.js only exposes `NEXT_PUBLIC_` variables to browser code. A project API key is public and only allows ingestion and flag evaluation, so shipping it to the browser is expected, but keep it out of source anyway.

### Create the flag

In Amplitude, in the same project as your API key:

1. Open **Experiment**, then **Feature Flags**, and create a flag. Name it, and check the key is `new-checkout-flow` (or the key your code uses).
2. Leave evaluation mode on **Remote**, and bucketing on Amplitude ID.
3. Under deployments, pick the project API key. The SDK fetches with that key unless you set `experiment.deploymentKey`. You only need a separate deployment when you want a different key per environment.
4. Keep the single variant `on`, set the rollout to 100%, and activate the flag.

With the CLI, `amp flags create` takes the same settings: `--key`, `--name`, `--evaluation-mode remote`, `--variants '[{"key":"on"}]'` and `--rollout-percentage 100`.

### lib/amplitude.ts

Init runs once, at module scope. A `'use client'` component still renders on the server, so the `typeof window` check keeps init out of that pass, and the `started` flag stops a second init when Fast Refresh re-evaluates the module. `initAll` adds the Experiment client, which uses the project API key, so the file needs no flag settings. `amplitudeReady()` lets the flag hook wait until `amplitude.experiment()` exists.

```typescript
// Copy to lib/amplitude.ts in your app.
import * as amplitude from '@amplitude/unified';

let started = false;
let ready: Promise<void> = Promise.resolve();

export function initAmplitude() {
  if (started || typeof window === 'undefined') return;

  const apiKey = process.env.NEXT_PUBLIC_AMPLITUDE_API_KEY;
  if (!apiKey) {
    console.warn(
      'Amplitude is off: set NEXT_PUBLIC_AMPLITUDE_API_KEY in .env.local and restart the dev server. Find the key in Amplitude under Settings > Projects > your project > General.',
    );
    return;
  }

  // Experiment uses this project API key too, so flags need no separate deployment key.
  ready = amplitude.initAll(apiKey, {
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

// Resolves once initAll has finished, so amplitude.experiment() is available.
export function amplitudeReady() {
  return ready;
}

initAmplitude();

export { amplitude };
```

### lib/use-flag.ts

`initAll` does not fetch variants. The hook calls `fetch()` once per page load, after init, and reports `ready: false` until it settles, so the page never shows the new flow and then takes it away. `variant()` is what sends the exposure, so the exposure goes out when the component reads the flag, not when the fetch returns. If the fetch fails or there is no key, `variant` is `undefined` (or a variant cached from an earlier visit) and the page shows the default.

```typescript
// Copy to lib/use-flag.ts in your app.
'use client';

import { useEffect, useState } from 'react';
import { amplitude, amplitudeReady } from '@/lib/amplitude';

let fetched: Promise<void> | undefined;

// One variant fetch per page load. A failed fetch resolves too, and variant() then falls back.
function fetchVariants() {
  fetched ??= amplitudeReady()
    .then(() => amplitude.experiment()?.fetch())
    .then(
      () => undefined,
      () => undefined,
    );
  return fetched;
}

export type Flag = { ready: boolean; variant?: string };

// ready is false until the fetch settles, so the page never shows one variant and then swaps it.
export function useFlag(flagKey: string): Flag {
  const [flag, setFlag] = useState<Flag>({ ready: false });

  useEffect(() => {
    let active = true;
    fetchVariants().then(() => {
      if (!active) return;
      // Reading the variant is what sends the exposure event.
      setFlag({ ready: true, variant: amplitude.experiment()?.variant(flagKey).value });
    });
    return () => {
      active = false;
    };
  }, [flagKey]);

  return flag;
}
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

### Branch on the flag

In any client component, render the new flow only when the flag is ready and on. Track the new flow's events with a name a real app would use. This is the cart's checkout row from this folder:

```typescript
'use client';

import { useState } from 'react';
import { amplitude } from '@/lib/amplitude';
import { useFlag } from '@/lib/use-flag';

export function CheckoutButtons() {
  const { ready, variant } = useFlag('new-checkout-flow');
  const [status, setStatus] = useState('');

  return (
    <div aria-busy={!ready} style={{ display: 'flex', gap: 12, alignItems: 'center', marginBottom: 24 }}>
      <button type="button" onClick={() => setStatus('Checkout started')}>
        Checkout
      </button>
      {ready && variant === 'on' && (
        <button
          type="button"
          onClick={() => {
            amplitude.track('Express Checkout Clicked');
            setStatus('Express checkout started');
          }}
        >
          Express checkout
        </button>
      )}
      {status && <p role="status">{status}</p>}
    </div>
  );
}
```

## What you get

* `[Experiment] Exposure` each time a user is first shown a variant in a session, with `[Experiment] Flag Key` (`new-checkout-flow`) and `[Experiment] Variant` (`on`). The browser sends it as `$exposure` with `flag_key` and `variant`, and Amplitude renames it on ingestion. Exposure events don't count toward your event volume.
* The same device id, session and user on the exposure and on your analytics events, because the Experiment client reads its identity from the analytics SDK. Chart `Express Checkout Clicked` against the flag's users with no joins.
* `Express Checkout Clicked`, sent only when the flag is on and the user clicks the new button.
* The autocaptured analytics events from the same init: `[Amplitude] Page Viewed`, session start and end, and form interactions.

Users outside the rollout get the default `off` variant. The SDK sends a `$exposure` for it with no `variant`, and Amplitude does not record it as an exposure, so only users who saw `on` show up as exposed.

## Roll back

Set the flag's rollout to 0% and save. Each browser's next fetch returns the default `off` variant, and the Express checkout button no longer renders. The SDK still sends one `$exposure` with no `variant`, which Amplitude does not count as an exposure. Don't use testers for this: testers force a variant for listed ids and leave everyone else on the rollout. Rollback takes effect on the next page load, not in pages already open, and a browser whose fetch fails keeps the variant it cached last time.

## Plan requirements

Read from [amplitude.com/pricing](https://amplitude.com/pricing) on 29 December 2026. Check the page for current terms.

* The Free plan covers this example: feature flags are unlimited on every plan, and Free includes 2M events a month.
* Free and Plus include 1 active experiment, Growth and Enterprise 2, with an add-on for more. Experiment results and A/B/n testing need Growth or Enterprise. This example is a flag, not an experiment.

## No account yet

The app runs without a key. With no `NEXT_PUBLIC_AMPLITUDE_API_KEY`, init logs one console warning and is skipped, no requests leave the browser, and the cart shows the standard Checkout button only. `npm run check:local` checks everything this folder can check without an account. To get a key, [sign up for free](https://app.amplitude.com/signup).

## Verify it worked

1. **Network tab.** With the key set, run `npm run dev`, open `http://localhost:3000/cart` and filter the Network tab for `amplitude`. A `GET` to `api.lab.amplitude.com/sdk/v2/vardata` returns `200` with `"new-checkout-flow":{"key":"on"` in its body (`api.lab.eu.amplitude.com` for EU). The Express checkout button appears.
2. **Exposure.** A `POST` to `api2.amplitude.com` carries a `$exposure` event with `flag_key` and `variant`. The SDK compresses request bodies of 2 KB or more, so read the events with the Instrumentation Explorer Chrome extension, which also shows your `device_id`.
3. **User Profiles.** In Amplitude, go to Users > User Profiles and search your device id. Within ten seconds to a minute the stream shows `[Experiment] Exposure` with `[Experiment] Flag Key: new-checkout-flow` and `[Experiment] Variant: on`, and `Express Checkout Clicked` after you click it.
4. **Rollback.** Set the rollout to 0% and reload the cart. The vardata response now has `"key":"off"` with `"default":true`, the button is gone, and the only exposure sent has no `variant`. User Profiles shows no new `[Experiment] Exposure`.
5. **`npm run check:local`** (this folder), also `npm test`. Needs no account. Builds the app with a placeholder key and answers every `*.amplitude.com` request locally, including the variant fetch. With the flag answered on, it asserts the button renders, one `$exposure` with `flag_key: new-checkout-flow` and `variant: on`, and one `Express Checkout Clicked`, all on one device id. With the default `off` variant a 0% rollout returns, it asserts no button, no `Express Checkout Clicked` and exactly one `$exposure` with no `variant`. With an empty answer, it asserts the same with no exposure at all. It then rebuilds with no key and asserts one console warning, no Amplitude requests, and a working standard checkout.
6. **`npm run verify`** (this folder). Needs a project's API and secret keys, a flag named `new-checkout-flow` rolled out to everyone, and the full repo, because it imports `runner/env.mjs`. It does not work from a copied folder. It opens the cart on `http://localhost:3215`, clicks Express checkout, waits until Amplitude accepted the uploads, then polls the Dashboard REST API until the exposure with variant `on` and `Express Checkout Clicked` are ingested for that device. With `EXPECT_VARIANT=off` and the rollout at 0%, it asserts the button is absent, the browser sent at most one exposure and it has no `variant`, and neither the click nor any exposure is ingested.

To watch the SDK work in the console, add `logLevel: amplitude.Types.LogLevel.Debug` inside the `analytics` block of `initAll`.

## Gotchas

* **Flash of the default.** Until the fetch settles, `useFlag` returns `ready: false`. Render nothing for the gated part (or a placeholder of the same size) until then, as the cart does. Rendering the default and then swapping in the new flow makes the page jump.
* **Variants are cached across reloads.** The SDK stores the last fetched variants in `localStorage` and `variant()` reads them. The hook waits for a fresh fetch, but if that fetch fails, the user keeps the variant from their last visit.
* **A failed fetch falls back to the default.** No network, an ad blocker, or a flag not attached to the project API key all mean no variant, so the user gets the standard flow.
* **Exposure happens on read.** Call `variant()` only where the user actually sees the branch. Reading a flag in a component that never renders it still counts the user as exposed. `amplitude.experiment()?.all()` reads every variant without an exposure.
* **Server Components can't read this variant.** The variant lives in the browser. A Server Component or route handler that needs the flag must evaluate it on the server with `@amplitude/experiment-node-server`, which is a separate setup with a server deployment key and local evaluation, out of scope here.
* **Use `localhost`, not `127.0.0.1`, with `next dev`.** Next.js 16 treats `127.0.0.1` as a different origin and blocks the dev client, so the page renders but the SDK never starts. `next start` doesn't have this problem.
* **Many projects.** `amp projects list` returns 50 at a time. Use `--q <name>` to find yours.
* **There is no Next.js package.** `@amplitude/nextjs`, `@amplitude/analytics-nextjs`, `@amplitude/react` and `@amplitude/experiment-react-client` do not exist.
* **Don't install `@amplitude/unified` and `@amplitude/analytics-browser` together.** Pick one. Running them side by side breaks device id joins, and then exposures don't line up with events.
* **`serverZone` goes at the top level of `initAll`.** Nested under `analytics`, it is silently overwritten. It also sends the Experiment client to the EU hosts. EU keys only work against EU hosts, so an EU project needs `NEXT_PUBLIC_AMPLITUDE_REGION=eu`.
* **`NEXT_PUBLIC_*` variables are inlined at build time.** Restart the dev server after changing one, and rebuild for production.
* **Identity.** This example has no login, so flags are bucketed by device. When you add login, call `amplitude.setUserId()` with an opaque internal id after login, never an email or name, and fetch again so the user gets their own variant. See [Track unique users](https://amplitude.com/docs/data/sources/instrument-track-unique-users).
* **Don't gate billing or access on a client flag.** Anyone can change what their browser renders. Check entitlements on the server.
* **Dashboard REST limits** (for `verify`): User Search plus User Activity share 360 requests an hour per project and 5 concurrent per key. Ingest to lookup takes 10 to 60 seconds.

## Run this example

```sh
cp .env.example .env.local
npm ci
npm run dev
```

App keys (`NEXT_PUBLIC_AMPLITUDE_API_KEY`, `NEXT_PUBLIC_AMPLITUDE_REGION`) go in `.env.local`, which Next.js reads. Harness keys (`BUILDER_EXAMPLES_AMPLITUDE_*`) go in `.env`, which `runner/env.mjs` reads for `npm run verify`. `.env.example` documents both. `check:local` and `verify` each rebuild `.next` with their own key, so run `npm run build` again before `npm start`.
