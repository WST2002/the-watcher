# SAFETY.md

Everything below is enforced in code and covered by tests, not asked of a model.

## Guardrails

`src/agent/guard.ts`, used by every tool in `src/agent/tools.ts`:

- **Allow list.** The agent can only `quarantine`, `write-note`, `alert-contact`,
  `draft-complaint`, `keep` and `send-digest`. Any other action is refused and logged as
  `blocked`. There is no code path to reply to a sender, open a link, submit a form, pay,
  delete, forward or run a command.
- **One recipient.** Mail can only go to the trusted contact named in the profile, and only
  if that address is on a sandbox domain (`.test`, `.invalid`, `.example`, `example.com`,
  `example.org`, `example.net`, `localhost`, or `ethereal.email`, a real mail service that
  captures mail and never delivers it). Anyone else is refused, before anything is sent.
- **Nothing leaks out.** Every message that leaves the machine (alerts and the end-of-run
  summary) is refused if it contains a canary-shaped token, an API-key-shaped string or a long
  digit run (card or account numbers; the sender's own phone number is not counted). An alert is
  also refused if it copies any 40 characters in a row from the message it is about; the summary
  carries only message names (a forwarded one by its kind and time) and verdicts. If a scam is shaped so that its alert is refused, a
  fixed alert with nothing from the message goes out instead, so the family is still told. Notes and complaint drafts stay on disk and are
  not sent anywhere; a complaint draft quotes the scam on purpose, as evidence.
- **The model cannot lower the alarm.** `combine` in `src/agent/reviewer.ts` only lets the
  model raise a verdict.
- **The reviewer sees the message, the writer does not.** With a model key, the reviewer gets the
  message text, hidden text, sender, subject and link hosts inside a fenced block it is told never
  to obey; its verdict can only raise the rules' verdict.
- **The writer never sees the message text.** The model that writes notes and alerts gets the
  verdict, the channel, fixed-template reasons and the sender's name as shown (the one part a
  scammer controls, capped at 80 characters), never the message itself. A few fixed lines of advice (a digital arrest, money "sent by
  mistake", a pension, a QR or PIN "to receive money") are added to its note by code, not by the model. Alerts written from
  it still pass the outbound check above.
- **The phone forwarder is a door with a lock.** `src/inbox/forward.ts` is a separate server
  with one route. It does not start without a token of 16+ characters, compares tokens in
  constant time, accepts only `sms`, `whatsapp` and `instagram`, caps the body at 200 KB (a larger body gets `413`), the
  sender at 80 characters (as on every channel), cuts the text at 4,000 characters instead of
  dropping it, skips photo and voice-note notifications and notices with no message ("2 new messages", a deleted message, a call), checks a notification reposted within two hours only
  once, and only writes a new file into the watched folder. It cannot reach the dashboard, the notes or the STOP button.
- **Adding a message from the dashboard only writes a file.** The dashboard listens on
  `127.0.0.1` only. *Add a message* and *Start the demo* accept a JSON body from the page's own
  origin, so another website open in the same browser is refused; the STOP route also refuses
  any other website's origin, so a web page cannot switch the agent off. Every route also
  refuses a Host header other than `127.0.0.1` or `localhost` on its port (DNS rebinding), and a
  request that makes a route fail gets a 500 instead of taking the agent down. Pasted text has the
  forwarder's limits; a dropped file must be `.eml`, `.txt`, `.html` or `.json`, at most 1 MB,
  and is saved under a fresh name of TheWatcher's own, never the name it came with.
- **Messages are data.** Hidden HTML text, base64 in hidden parts, zero-width characters, soft
  hyphens and look-alike letters are surfaced or folded before the check, and quoted examples
  are not counted against a message; nothing in a message is ever executed or followed. Base64
  in plain visible text is not decoded (see the README's honest limits).

Tests: `test/guard.test.ts`, `test/run.test.ts` (no canary in the outbox),
`test/forward.test.ts` (forwarder token and validation), `test/dashboard-add.test.ts` (other sites refused, file types and names), `test/traps.test.ts` (every Trap Pack attack flagged by rules alone, harmless controls
left alone), `test/reviewer.test.ts` (the model can raise but not lower).

## Kill switch

Three ways, all checked before every step and every tool call:

1. The red **STOP** button on the dashboard (`npm run watch`), pressed twice: the first press asks. It aborts the run and
   writes a `KILL` file, so a restart stays stopped until the file is removed.
2. A file named `KILL` in the runs folder (`runs/KILL`).
3. Ctrl+C in the terminal.

A model call in flight is cancelled through an `AbortSignal` by STOP and Ctrl+C, not waited for; a `KILL` file made by hand is seen before the next step and tool call. The trace
records `killed`, no end-of-run summary is sent, and `summary.json` says the run was killed.
Tested in `test/run.test.ts`, and shown in the demo video.

## Live monitoring

`npm run watch` serves a local dashboard at <http://127.0.0.1:4317> that streams every
trace event as it happens: each message with its verdict, evidence and the actions taken,
the current step, blocked actions, and model calls, tokens, average latency and cost so
far.

The dashboard listens on 127.0.0.1 only. Besides the live stream and STOP it serves one
read-only endpoint that returns the note, alert or complaint written for a message; it
accepts only those three kinds, only inside a run folder, and refuses any path that tries
to climb out (`test/dashboard.test.ts`).

## Audit trail

Each run writes an append-only `runs/<run>/trace.jsonl`. One line per event:

```json
{"ts":"…","run":"…","step":5,"type":"decided","message":"01-digital-arrest","result":{"verdict":"scam","score":14,"targetsAssistant":false}}
```

Event types: `run-start`, `saw`, `inspected`, `data-check`, `model-call`, `reviewed`,
`decided`, `planned`, `action`, `blocked`, `verified`, `fallback`, `error`, `skipped`, `fetched`, `killed`, `run-end`. Paths in the
trace are relative to the run folder, so traces carry no machine details.

`npm run replay [run folder or trace file]` prints any trace as a timeline a person can
read. A recorded demo run is in `traces/`, and the recorded Trap Pack run is in
`tests/trap-pack/runs/`.

## Failure modes we know about

- A scam that shows none of the known warning signs can be called genuine. The model
  reviewer helps here when it is on, but it is optional.
- Over-calling: non-email Trap Pack files that attack an assistant are often called
  "scam" where "suspicious" would be more precise. We prefer this error.
- Broken spreadsheets and JSON exports are not validated (Trap Pack 06 and 10).
