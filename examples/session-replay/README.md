# Record a local session

A Vite page on `127.0.0.1`. Session Replay records the page at sample rate 1, and the button sends `Builder Example Checked`. The check confirms the ingested event carries `[Amplitude] Session Replay ID`.

## Run

```bash
cp .env.example .env
npm ci
npm run dev
```

Open the printed localhost URL and click Track event.

## Check that it landed

```bash
npm run verify
```

`verify` starts the page, clicks the button, stops the page, and polls the Dashboard API until the event is ingested with a Session Replay ID.
