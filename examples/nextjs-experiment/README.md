# How to run an A/B test in a Next.js app

Source: there is no build page for this yet. The closest is https://amplitude.com/build/nextjs-feature-flags, which this example builds on.

An A/B test shows different users different versions of one thing and measures which version leads to more of an outcome. Here the experiment `checkout-cta-copy` splits users between two labels on the cart's checkout link, `Checkout` (control) and `Buy now` (treatment), and the outcome is `Order Completed` on the next page. The Experiment client inside `@amplitude/unified` assigns the variant with the same identity as your analytics, so Amplitude can join each user's exposure to their order. The label comes from the variant's payload, so you change copy in Amplitude, not in code. This folder is a small Next.js 16 app that proves the files below run. The job is adding them to your own app, not copying this one.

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
6. The experiment has to exist in Amplitude, and CLI 0.8.0 has no experiment commands. Don't try to create it with `amp flags create`, which makes a feature flag, not an experiment. Give the user the steps in [Create the experiment](#create-the-experiment) with their experiment key, variants and payloads filled in, and tell them to start it only when they are ready to collect results.
7. Tell the user to restart the dev server, then how to check it worked, from [Verify it worked](#verify-it-worked), and how to read the results, from [Read the results](#read-the-results).

## Add this to your app

Needs Next.js 13 or later with the App Router, TypeScript and the default `@/` import alias. Current Next.js needs Node.js 20.9 or later. If your app uses `src/`, put `lib/` and `components/` inside it.

You add five things: the SDK, your API key in `.env.local`, an experiment in Amplitude, three files (`lib/amplitude.ts`, `lib/use-variant.ts` and `components/AnalyticsProvider.tsx`), and one wrap in your root layout. Then the component under test calls `useVariant`, and the page where the outcome happens tracks it.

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

### Create the experiment

The CLI can't create experiments yet, so this is done in Amplitude, in the same project as your API key:

1. Open **Experiment**, then **Experiments**, and create an experiment. Choose an A/B test. Name it, and check the key is `checkout-cta-copy` (or the key your code uses).
2. Leave evaluation mode on **Remote**, and bucketing on Amplitude ID.
3. Keep two variants, `control` and `treatment`. Give each a JSON payload with the value the page shows: `{"label":"Checkout"}` for control and `{"label":"Buy now"}` for treatment.
4. Under deployments, pick the project API key. The SDK fetches with that key unless you set `experiment.deploymentKey`.
5. Set allocation to 100% of users and keep the split even, then **Start** the experiment. Until it starts, the fetch assigns no variant and everyone sees control's label with no exposure.

You can add the primary metric now or later; [Read the results](#read-the-results) covers it.

### lib/amplitude.ts

Init runs once, at module scope. A `'use client'` component still renders on the server, so the `typeof window` check keeps init out of that pass, and the `started` flag stops a second init when Fast Refresh re-evaluates the module. `initAll` adds the Experiment client, which uses the project API key, so the file needs no experiment settings. `amplitudeReady()` lets the variant hook wait until `amplitude.experiment()` exists. If you already added this file from the Next.js feature flags example, it is the same file.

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

### lib/use-variant.ts

`initAll` does not fetch variants. The hook calls `fetch()` once per page load, after init, and reports `ready: false` until it settles. It returns the variant key and its payload. `variant()` is what sends the exposure, so the exposure goes out when the component under test reads the experiment, not when the fetch returns. If the fetch fails, there is no key, or the user isn't in the experiment, `variant` and `payload` are `undefined` (or a variant cached from an earlier visit).

```typescript
// Copy to lib/use-variant.ts in your app.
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

export type Assignment<Payload> = { ready: boolean; variant?: string; payload?: Payload };

// ready is false until the fetch settles. Call this only where the variant is shown: reading it sends the exposure.
export function useVariant<Payload = unknown>(experimentKey: string): Assignment<Payload> {
  const [assignment, setAssignment] = useState<Assignment<Payload>>({ ready: false });

  useEffect(() => {
    let active = true;
    fetchVariants().then(() => {
      if (!active) return;
      const { key, payload } = amplitude.experiment()?.variant(experimentKey) ?? {};
      setAssignment({ ready: true, variant: key, payload: payload as Payload | undefined });
    });
    return () => {
      active = false;
    };
  }, [experimentKey]);

  return assignment;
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

### Show the variant

Call `useVariant` in the component that renders the thing under test, and render from the payload. The code never says which label belongs to which variant, so you can change the copy, or add a variant, in Amplitude without a deploy. Control's label is the fallback. This is the cart's checkout link from this folder:

```typescript
'use client';

import Link from 'next/link';
import { useVariant } from '@/lib/use-variant';

export function CheckoutLink() {
  const { ready, payload } = useVariant<{ label?: unknown }>('checkout-cta-copy');
  // Control's label until the variant settles, and whenever there is none: no key, a failed fetch, or not in the experiment.
  const label = typeof payload?.label === 'string' ? payload.label : 'Checkout';

  return (
    <p aria-busy={!ready}>
      <Link href="/checkout">{label}</Link>
    </p>
  );
}
```

### Track the outcome

Track the outcome where it happens, with a name a real app would use. Here it is `Order Completed` on the checkout page, with a plain number for the order total. This page doesn't read the experiment, so it sends no exposure:

```typescript
'use client';

import { useState } from 'react';
import { amplitude } from '@/lib/amplitude';

export function PlaceOrder() {
  const [placed, setPlaced] = useState(false);

  return (
    <>
      <button
        type="button"
        disabled={placed}
        onClick={() => {
          amplitude.track('Order Completed', { order_total: 12 });
          setPlaced(true);
        }}
      >
        Place order
      </button>
      {placed && <p role="status">Order placed</p>}
    </>
  );
}
```

## What you get

* `[Experiment] Exposure` the first time in a session a user sees the cart's checkout link with a variant assigned, with `[Experiment] Flag Key` (`checkout-cta-copy`) and `[Experiment] Variant` (`control` or `treatment`). The browser sends it as `$exposure` with `flag_key` and `variant`, and Amplitude renames it on ingestion. Exposure events don't count toward your event volume.
* The label from the assigned variant's payload: `Checkout` for control, `Buy now` for treatment.
* `Order Completed` with `order_total` when the user places the order, on the same device id, session and user as the exposure, because the Experiment client reads its identity from the analytics SDK. Experiment analysis counts an order only for users who were exposed first.
* The autocaptured analytics events from the same init: `[Amplitude] Page Viewed`, session start and end, and form interactions.

When the fetch assigns no variant, the link shows control's label and no exposure is sent, so that user is left out of the analysis.

## Read the results

This part is manual; `npm run verify` checks that exposures and orders reach Amplitude, not the analysis.

1. Open the experiment in Amplitude. Under metrics, add a primary metric: the share of exposed users who fired `Order Completed`. Save.
2. Open **Analysis**. Amplitude compares treatment against control on that metric, for users from their first exposure on.
3. Decide how many users and how long the test needs before you start, and don't stop early because the numbers look good on day one.
4. When the test is done, roll out the winner (or keep control) and end the experiment. Ending it frees the active experiment slot.

## Plan requirements

Read from [amplitude.com/pricing](https://amplitude.com/pricing) on 30 December 2026. Check the page for current terms.

* Feature flags are unlimited on every plan, and Free includes 2M events a month.
* Free and Plus include 1 active experiment, Growth and Enterprise 2, with an add-on for more.
* The pricing table lists A/B/n testing and experiment results as not included on Free and Plus, and included on Growth and Enterprise.
* So the files and the exposures work on any plan, but reading this test's results in Amplitude needs Growth or Enterprise.

## No account yet

The app runs without a key. With no `NEXT_PUBLIC_AMPLITUDE_API_KEY`, init logs one console warning and is skipped, no requests leave the browser, the link shows control's label, and the order still goes through. `npm run check:local` checks everything this folder can check without an account. To get a key, [sign up for free](https://app.amplitude.com/signup).

## Verify it worked

1. **Network tab.** With the key set and the experiment started, run `npm run dev`, open `http://localhost:3000/cart` and filter the Network tab for `amplitude`. A `GET` to `api.lab.amplitude.com/sdk/v2/vardata` returns `200` with `"checkout-cta-copy"` and your variant's `payload` in its body (`api.lab.eu.amplitude.com` for EU). The link shows that payload's label.
2. **Exposure.** A `POST` to `api2.amplitude.com` carries a `$exposure` event with `flag_key` and `variant`. The SDK compresses request bodies of 2 KB or more, so read the events with the Instrumentation Explorer Chrome extension, which also shows your `device_id`. Then select the link and place the order; the next upload carries `Order Completed`.
3. **User Profiles.** In Amplitude, go to Users > User Profiles and search your device id. Within ten seconds to a minute the stream shows `[Experiment] Exposure` with `[Experiment] Flag Key: checkout-cta-copy` and your `[Experiment] Variant`, then `Order Completed`.
4. **The other variant.** Open the cart in a private window. That is a new device, which can land in the other variant; it takes a few tries, since each new device has an even chance.
5. **`npm run check:local`** (this folder), also `npm test`. Needs no account. Builds the app with a placeholder key and answers every `*.amplitude.com` request locally, including the variant fetch. For control and for treatment, it asserts the link's label, one `$exposure` on the cart with that variant, then `Order Completed` with `order_total: 12`, all on one device id. With no variant, it asserts control's label, no exposure, and the order still tracked. It then rebuilds with no key and asserts one console warning, no Amplitude requests, and a working checkout.
6. **`npm run verify`** (this folder). Needs a project's API and secret keys, an experiment `checkout-cta-copy` set up as in [Create the experiment](#create-the-experiment) and started, and the full repo, because it imports `runner/env.mjs`. It does not work from a copied folder. It opens the cart on `http://localhost:3217` with a fresh device, reads the variant the SDK fetched, checks the label matches that variant's payload, places the order, waits until Amplitude accepted the uploads, then polls the Dashboard REST API until the exposure with that variant and `Order Completed` are ingested for that device. It prints the device id and variant. `VERIFY_RUNS=4` tries up to four fresh devices and stops once it has seen both variants.

To watch the SDK work in the console, add `logLevel: amplitude.Types.LogLevel.Debug` inside the `analytics` block of `initAll`.

## Gotchas

* **Send the exposure only where the variant is shown.** Call `useVariant` in the component that renders the tested thing, and nowhere else. Reading the experiment on a page that doesn't show it counts users who never saw the change, which dilutes the result. `amplitude.experiment()?.all()` reads every variant without an exposure.
* **Bucketing is sticky by Amplitude ID.** A returning user keeps their variant across visits. A new browser or device is a new Amplitude ID and can get the other variant, until login merges them under one user.
* **Variants are cached across reloads.** The SDK stores the last fetched variants in `localStorage`. The hook waits for a fresh fetch, but if that fetch fails, the user gets the variant from their last visit.
* **Flash of control.** The link shows control's label until the fetch settles, so treatment users can see `Checkout` change to `Buy now`. When the change is bigger than a label, render a placeholder of the same size until `ready` is true.
* **Sample size and run time.** Small differences need many users. Set the sample size and duration before you start, run whole weeks so weekdays and weekends both count, and don't end the analysis early when a result first looks significant.
* **Keep the payload shape stable.** The code reads `payload.label` and falls back to control's label when it's missing. A typo in a payload's JSON shows control's label to that variant, which makes the test compare control with itself.
* **Server Components can't read this variant.** The variant lives in the browser. Rendering a variant on the server needs `@amplitude/experiment-node-server` with a server deployment key, a separate setup out of scope here.
* **Use `localhost`, not `127.0.0.1`, with `next dev`.** Next.js 16 treats `127.0.0.1` as a different origin and blocks the dev client, so the page renders but the SDK never starts. `next start` doesn't have this problem.
* **Many projects.** `amp projects list` returns 50 at a time. Use `--q <name>` to find yours.
* **There is no Next.js package.** `@amplitude/nextjs`, `@amplitude/analytics-nextjs`, `@amplitude/react` and `@amplitude/experiment-react-client` do not exist.
* **Don't install `@amplitude/unified` and `@amplitude/analytics-browser` together.** Pick one. Running them side by side breaks device id joins, and then exposures don't line up with orders.
* **`serverZone` goes at the top level of `initAll`.** Nested under `analytics`, it is silently overwritten. It also sends the Experiment client to the EU hosts. EU keys only work against EU hosts, so an EU project needs `NEXT_PUBLIC_AMPLITUDE_REGION=eu`.
* **`NEXT_PUBLIC_*` variables are inlined at build time.** Restart the dev server after changing one, and rebuild for production.
* **Identity.** This example has no login, so users are bucketed by device. When you add login, call `amplitude.setUserId()` with an opaque internal id after login, never an email or name, and fetch again. See [Track unique users](https://amplitude.com/docs/data/sources/instrument-track-unique-users).
* **Dashboard REST limits** (for `verify`): User Search plus User Activity share 360 requests an hour per project and 5 concurrent per key. Ingest to lookup takes 10 to 60 seconds.

## Run this example

```sh
cp .env.example .env.local
npm ci
npm run dev
```

App keys (`NEXT_PUBLIC_AMPLITUDE_API_KEY`, `NEXT_PUBLIC_AMPLITUDE_REGION`) go in `.env.local`, which Next.js reads. Harness keys (`BUILDER_EXAMPLES_AMPLITUDE_*`) go in `.env`, which `runner/env.mjs` reads for `npm run verify`. `.env.example` documents both. `check:local` and `verify` each rebuild `.next` with their own key, so run `npm run build` again before `npm start`.
