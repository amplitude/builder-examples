# Signup funnel

A Vite page on `127.0.0.1`. One click sends `Signup Started` and then `Signup Completed` for the same user. The check confirms both events were ingested in that order.

This is the event pair behind the signup funnel on the Builders page. It does not create a saved chart.

## Run

```bash
cp .env.example .env
npm ci
npm run dev
```

Open the printed localhost URL and click Complete signup.

## Check that it landed

```bash
npm run verify
```
