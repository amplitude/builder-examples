# Send one event from Node

Tracks `Builder Example Checked` with the Node SDK, then waits until the Dashboard API shows that event for a new user id.

## Run

```bash
cp .env.example .env
npm ci
npm start
```

`npm start` prints the user id it sent. It does not print the keys.

## Check that it landed

```bash
npm run verify
```

`verify` sends a fresh event and polls [User Search](https://amplitude.com/docs/apis/analytics/dashboard-rest) and User Activity until the event shows up. Ingest usually takes under a minute. The check gives up after about two and a half minutes.

The nightly bot runs `npm ci && node verify.mjs` with `BUILDER_EXAMPLES_AMPLITUDE_API_KEY` and `BUILDER_EXAMPLES_AMPLITUDE_SECRET_KEY` already in the environment. It does not read a `.env` from the clone.
