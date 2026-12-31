# builder-examples

Runnable examples for [Amplitude for Builders](https://amplitude.com/builders).

Each example runs locally. A nightly bot runs the non-destructive ones and checks that the data landed in a sandbox Amplitude project. Nothing here is deployed.

The layout contract is in [DESIGN.md](./DESIGN.md).

## Examples

| Example | What it checks |
| --- | --- |
| [examples/instrument-node](./examples/instrument-node) | Node SDK sends one custom event, then the Dashboard API shows it. |
| [examples/instrument-browser](./examples/instrument-browser) | A local page sends an autocaptured page view and one custom event, then the Dashboard API shows both. |
| [examples/nextjs-web-analytics](./examples/nextjs-web-analytics) | A Next.js App Router app sends autocaptured page views and a session start, keeps UTMs through a `proxy.ts` redirect, then the Dashboard API shows them. |
| [examples/react-web-analytics](./examples/react-web-analytics) | A Vite and React Router app sends page views, sessions and campaign attribution; a local check inspects payloads and Dashboard REST confirms ingestion. |
| [examples/nextjs-experiment](./examples/nextjs-experiment) | A Next.js App Router app labels a checkout link from an A/B test's variant payload and tracks the order that follows; a local check inspects the exposure and conversion for each variant, and Dashboard REST confirms ingestion. |

Copy [`.env.example`](./.env.example) to `.env` in an example directory and fill in the keys. The nightly bot does not use that file. It needs the same variable names in its own environment.
