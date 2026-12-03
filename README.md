# builder-examples

Runnable examples for [Amplitude for Builders](https://amplitude.com/builders).

Each example runs locally. A nightly bot runs the non-destructive ones and checks that the data landed in a sandbox Amplitude project. Nothing here is deployed.

The layout contract is in [DESIGN.md](./DESIGN.md).

## Examples

| Example | What it checks |
| --- | --- |
| [examples/instrument-node](./examples/instrument-node) | Node SDK sends one custom event, then the Dashboard API shows it. |
| [examples/instrument-browser](./examples/instrument-browser) | A local page sends an autocaptured page view and one custom event, then the Dashboard API shows both. |
| [examples/session-replay](./examples/session-replay) | A local page records the session, then the Dashboard API shows the event's Session Replay ID. |
| [examples/signup-funnel](./examples/signup-funnel) | A local page sends Signup Started and Signup Completed, then the Dashboard API shows them in that order. |

Copy [`.env.example`](./.env.example) to `.env` in an example directory and fill in the keys. The nightly bot does not use that file. It needs the same variable names in its own environment.
