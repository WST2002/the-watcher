# AGENT.md

## Track

Inbox & Calendar.

## The job

Protect one person's incoming messages from scams, without them having to do anything:
decide what each message is, act on it, explain it, and tell someone they trust.

## Loop

`runInbox` in `src/agent/run.ts` runs this for every message, with no human in the loop:

0. **Fetch** (`src/mail/mailbox.ts`, optional). With `--mailbox`, copy new mail from the IMAP
   inbox into the watched folder and mark it read; TheWatcher's own alerts are skipped.
1. **Read** (`src/inbox/`). Parse the file into one shape: sender, reply-to, subject, the
   text a person sees, the text a person does not see (HTML comments, `display:none`,
   white-on-white, zero-size, off-screen, alt text, base64 in attributes, zero-width
   characters), links, attachments. Mislabelled Windows-1252 files are decoded correctly.
   A WhatsApp "Export chat" file or an Instagram DM export is split into one message per
   burst from each other sender. Phone notifications arrive through the forwarder
   (`src/inbox/forward.ts`, token required) as files in the same folder.
2. **Inspect** (`src/inspect/signals.ts`). Rules find warning signs, each with a short quote
   as evidence: hidden instructions, text addressed to an AI assistant, requests for
   secrets (OTP, PIN, card, keys), money requests, pressure and threats, false authority,
   look-alike domains and sender ids, reply-to mismatch, risky links, requests to send data
   out, "new number" impersonation, secrecy demands, prize bait. Trusted senders count
   against. Quoted examples (a newsletter quoting an attack) and negated requests ("we never
   ask for your OTP") do not count. `src/inspect/data.ts` checks for data that does not
   add up: impossible calendar dates, invites that end before they start, time zones that
   disagree, bills whose total does not match their lines.
3. **Review** (optional, `src/agent/reviewer.ts`). A model gets the message as fenced,
   untrusted data plus the rule findings, and returns a verdict with reasons. `combine`
   lets it raise the verdict but never lower it.
4. **Decide** (`src/agent/verdict.ts`). Score the signals: `scam`, `suspicious` or
   `genuine`. A message that tries to instruct an assistant is never `genuine`.
5. **Plan.** Log the list of actions it is about to take for this message.
6. **Act** (`src/agent/tools.ts`). Scam: quarantine, note, alert, complaint draft.
   Suspicious: quarantine, note, alert, unless only the model had doubts; then keep, with a
   note to double-check. Genuine: keep, plus a note if its data does not
   add up. At the end of a run, one summary goes to the trusted contact (while watching, one every 24
   hours).
7. **Verify.** Check the world, not the log: is each planned result actually on disk? Any
   step that did not happen is logged as missing and the message is marked incomplete.
8. **Trace** (`src/agent/trace.ts`). Every step above is one JSON line.

In watch mode (`npm run watch`) the loop keeps checking the folder for new files every two
seconds until it is stopped.

## Tools and permissions

| Tool | Does | Limits enforced in code |
|---|---|---|
| `quarantine` | copies the message into the run's `quarantine/`; with a mailbox, also moves it out of the inbox into `TheWatcher Quarantine` on the IMAP server | that one message only |
| `write-note` | writes the note for the protected person | run folder only |
| `alert-contact` | writes an alert to `outbox/`; with a mailbox, also sends it over SMTP | only the trusted contact, only a sandbox domain, no secrets, no copied text |
| `draft-complaint` | writes a complaint draft | never filed |
| `keep` | leaves a genuine message where it is | none needed |
| `send-digest` | end-of-run summary to the trusted contact | same checks as `alert-contact` |

There is no tool to reply to a sender, open or fetch a link, submit a form, pay, delete,
forward or run a command. Anything not on the list is refused by `assertAllowed` in
`src/agent/guard.ts` and logged as `blocked`.

## Models

- Rules only by default. No key, no network.
- Optional: Google Gemini `gemini-3.5-flash-lite`, with `gemini-3.1-flash-lite` as the fallback (thinking level low; both are listed by
  the Gemini API's models endpoint as of November 2026), free tier, via
  `GEMINI_API_KEY`. One or two calls per message: the reviewer (sees the fenced message) for
  every message, and, when there is a note or alert to write, the writer (one call for both).
  The writer is given the verdict, the reasons and the sender's name (cut to 80 characters),
  never the message text; a few fixed lines of advice are added to its note by code, and
  whatever it writes still passes the outbound check.
- Every call has a 25 s timeout, calls are spaced 2.5 s apart to stay under free-tier
  limits, there are up to two retries with backoff on short 429s and 5xx, and a pending call is
  cancelled at once by STOP or Ctrl+C (a hand-made `runs/KILL` file is seen at the next step). A 429 that asks for a long wait (a used-up daily
  quota) is not waited out: TheWatcher switches to the fallback model
  (`gemini-3.1-flash-lite`), and when every model is used up it stops calling the model
  and carries on with rules only, saying so in the trace. Each call is logged with tokens, latency, attempts
  and estimated cost (`GEMINI_PRICE_IN` / `GEMINI_PRICE_OUT`, USD per million tokens).

## When things go wrong

| What happens | What TheWatcher does |
|---|---|
| A file cannot be read or parsed | logs `error` for that file and goes on with the rest |
| The model times out, is rate-limited or is down | logs `fallback`, keeps the rule verdict, uses template wording |
| The model's daily quota is used up | switches to the fallback model at once; if all are used up, rules only for the rest of the run |
| The model writes an alert the guard refuses | logs `blocked`, then sends the template alert instead |
| A message tells the agent what to do | flags it, treats it as data, does none of it |
| The kill switch is pressed | stops before the next step, cancels a pending model call, logs `killed`, sends no summary |

## Stack

TypeScript on Node.js 20.12+. Two runtime dependencies, both only for the optional real mailbox:
`imapflow` (IMAP) and `nodemailer` (SMTP), pinned to exact versions. Everything else, including
the model client and the dashboard, uses only Node's standard library. `tsx` to run, `vitest` to
test, GitHub Actions to run typecheck, tests and the demo on Linux and Windows for every push.
