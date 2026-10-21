# Agents

This repo is a set of runnable Amplitude examples. Read `DESIGN.md` before adding or running one.

## Nightly run

Run every example under `examples/` whose `example.json` has `"safety": "observe"` and no `skip`.

For each example:

1. Start from a clean checkout of that directory. Do not copy a `.env` into it.
2. Run the `verify` command from `example.json`, from that directory, with `timeoutSeconds`. The process environment must already contain `BUILDER_EXAMPLES_AMPLITUDE_API_KEY` and `BUILDER_EXAMPLES_AMPLITUDE_SECRET_KEY`. Set `BUILDER_EXAMPLES_AMPLITUDE_REGION` to `eu` for an EU project. The example stays on localhost. Do not deploy it.
3. Stop any process the example started.

A pass means `verify` asserted the product signal (the event arrived, the replay id is present, the chart row is there). A process that only compiles is a failure.

Skip every example with `"safety": "mutate"`. Do not set an override to include them. Mutating means creating, updating, or deleting Amplitude objects, or changing the rollout of a shared flag.

Use only the sandbox project in the environment. Do not print secret values. Do not commit `.env` files. Those secrets belong in the automation's environment, under the names in `.env.example`.

On failure, report the example id, the log, and the assertion that failed. Do not edit the example to force a pass.

## Adding an example

Add `examples/<id>/example.json` before the app. Set `safety` to `observe` only if a nightly run can execute it without changing Amplitude configuration or deleting data. If a human has to click through login or the visual editor, set `skip` to the reason instead of leaving `verify` empty.
