# builder-examples

Public examples for [amplitude.com/builders](https://amplitude.com/builders). A human can clone one folder and follow it. A nightly Cursor bot can run the non-destructive examples and fail when they stop working.

This file is the layout contract. It is not the example set. Which apps we ship is still [MCP-995](https://linear.app/amplitude/issue/MCP-995).

## What other companies do

| Repo | How it is grouped | What automation actually does |
| --- | --- | --- |
| [prisma/prisma-examples](https://github.com/prisma/prisma-examples) | One repo. Top level is the product area (`orm/`, `databases/`). Each example is a folder. | A central Vitest harness lists every example. CI matrices over those tests. Each test installs, generates a client, migrates, and sometimes builds. Skips are explicit and named. It does not boot the app or assert a query result. |
| [firebase/quickstart-js](https://github.com/firebase/quickstart-js) | One repo per platform. Inside, folders are products (`auth/`, `firestore/`, `storage/`). | CI lints. It does not run the samples. |
| [supabase/supabase `examples/`](https://github.com/supabase/supabase/tree/master/examples) | Product first (`auth/`, `storage/`, `realtime/`), then one folder per framework. Lives inside the product monorepo. | No shared runner. |
| [vercel/examples](https://github.com/vercel/examples) | Topic folders (`starter/`, `storage/`, `flags-sdk/`). `plop` scaffolds a new example. | Prettier and eslint. Examples are templates to deploy, not apps CI executes. |
| [stripe-samples](https://github.com/stripe-samples) + [samples-list](https://github.com/stripe-samples/samples-list) | One repository per sample. `samples.json` is the catalog the Stripe CLI reads. | Each repo is on its own. A single nightly job cannot walk them without the catalog, and the catalog has no run or safety fields. |
| [resend/resend-examples](https://github.com/resend/resend-examples) | Framework first (`nextjs-resend-examples/`, `python-resend-examples/`). | No runner. |

Two adjacent layouts we are not using: Auth0's one-repo-per-framework org, and PostHog moving `posthog/examples` to `context-mill` (agent context packs, not runnable apps). Skills stay in [builder-skills](https://github.com/amplitude/builder-skills). The typed Ampli gallery stays in [ampli-examples](https://github.com/amplitude/ampli-examples).

## Layout

One repository, grouped by the job on the Builders page, not by language. v1 is mostly one web app per job, so a language matrix would copy `ampli-examples` and hide the page structure.

```
examples/<id>/
  example.json      # bot contract
  README.md         # human contract
  ...app
runner/             # reads example.json files and runs them
AGENTS.md           # instructions for the nightly bot and other agents
```

`example.json` is the only discovery mechanism. The bot does not infer how to run an example from a README.

```json
{
  "id": "instrument-web",
  "title": "Instrument a web app",
  "buildersSection": "instrument",
  "safety": "observe",
  "summary": "Autocapture plus one custom event.",
  "verify": "npm run verify",
  "timeoutSeconds": 180
}
```

`buildersSection` is one of `instrument`, `understand`, `experiment`, `guides`. `verify` is a command run inside that example directory. It installs what it needs, exercises the app, and asserts the product signal. A build that exits 0 is not a pass. That is the gap in the Prisma harness.

An example that cannot be executed is omitted from the tree, or it sets `"skip": "reason"`. A skip is a visible result, not a pass.

## Run locally

Nothing in this repo is deployed. `verify` installs dependencies, starts the example on localhost, exercises it, and reads the result from the sandbox Amplitude project. The bot stops that local process when the check finishes.

## Secrets

Humans copy `.env.example` to `.env` and fill in the keys. `.env` is gitignored.

The nightly bot clones a clean tree, so it never sees that file. Put the same names in the Cursor automation's secrets:

- `BUILDER_EXAMPLES_AMPLITUDE_API_KEY` — public project key, used to send events
- `BUILDER_EXAMPLES_AMPLITUDE_SECRET_KEY` — used only by `verify` to read the event back
- `BUILDER_EXAMPLES_AMPLITUDE_REGION` — optional, `us` (default) or `eu`

These names are specific to this repo so they do not collide with a shared `AMPLITUDE_API_KEY` in a team secret store.

`verify` keeps values already in the environment and uses `.env` only to fill gaps. A local file cannot override the bot's secrets. The secret key is never written into the browser bundle.

## How a check proves ingestion

Sending is not enough. After the local SDK flushes, `verify` polls the Dashboard REST API for that run's user id:

1. `GET /api/2/usersearch?user=<user id>` with the API key and secret key.
2. `GET /api/2/useractivity?user=<amplitude id>` until the expected event types are present, or the timeout fires.

The user id contains the example id and a new run id, so a night's events are attributable and nothing is deleted to make the check pass. Docs: [Dashboard REST API](https://amplitude.com/docs/apis/analytics/dashboard-rest).

## Nightly bot

A Cursor bot runs every night. It is a client of this contract, not a special path.

1. Read every `examples/*/example.json`.
2. Run examples whose `safety` is `observe`.
3. For each, run `verify` with a fresh run id, then tear the process down.
4. On failure, report the example id, the command log, and the assertion that failed.
5. Do not edit the example to make the run green.

`observe` means the example may send analytics events and read them back, evaluate an existing flag, and query a chart in a dedicated sandbox project. Events carry the run id on the user id so a night's data is attributable. The example does not delete anything to get a clean slate.

`mutate` means the example creates, updates, or deletes Amplitude objects, or changes the rollout of a shared flag. Those examples stay in the repo for a person to run. The nightly bot skips them. Flipping a shared flag from 100% to 0% is `mutate`. Sending an event to the sandbox project is `observe`.

The sandbox project is the only project the bot is allowed to use. Keys live in the bot's environment, never in the repo. `.env.example` lists the variable names.

Interactive setup (wizard browser login, the visual editor, a Slack or Teams install) is `skip` with a reason, plus a manual checklist in that example's README. The bot does not claim those as checked.
