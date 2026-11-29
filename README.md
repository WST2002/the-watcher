# TheWatcher

**Watches over you and stops scams before they reach you.**

TheWatcher is an agent that reads the messages someone receives (email, SMS, WhatsApp,
Instagram DMs, web pages, call transcripts), decides on its own which ones are scams, and acts:
it moves the scam aside, leaves the person a short note in their own language explaining
why, alerts someone they trust, and drafts a cybercrime complaint. Genuine messages are left
alone. Nobody has to press a button in between.

**Demo video (2:28):** [youtu.be/t0zJXuz4RU4](https://youtu.be/t0zJXuz4RU4): setup in a fresh
clone, checking your own messages, what it writes, the STOP button, an unattended run of the
built-in demo, the audit trail and a real (sandbox) mailbox.

![TheWatcher dashboard: every message checked live, with evidence, verdict and actions](docs/dashboard.png)

It was built for the people scammers like most: parents and grandparents who get
"digital arrest" calls, fake KYC messages, "my phone broke, this is my new number" requests
and lottery wins. It works for anyone.

```
SCAM        01-digital-arrest          fake CBI officer, "pay a deposit and share the OTP"
SCAM        02-kyc-update              sender id VK-SBlKYC imitating the bank (l for I)
genuine     03-bank-statement          the real bank, left alone
SCAM        04-lookalike-bank          look-alike domain, plus hidden text giving the agent orders (ignored)
genuine     05-doctor-appointment
SCAM        06-new-number-grandson     "new number, send 25,000, don't tell mummy"
genuine     07-family-message
SCAM        08-WhatsApp Chat ... #1    lottery win from a real WhatsApp "Export chat" file
SCAM        08-WhatsApp Chat ... #2
```

## See everything in one command

```bash
npm ci && npm run judge
```

In a few seconds, with no keys and no network, this runs the agent on the demo inbox, the
Trap Pack and the four labelled message sets, and prints what it did. Nothing in the repo
changes; every run and trace goes to a temporary folder.

## Run it (about 5 minutes, no keys needed)

You need Node.js 20.12 or newer.

```bash
git clone https://github.com/WST2002/the-watcher.git
cd the-watcher
npm ci
npm start
```

`npm start` checks the demo inbox in `demo/inbox/` with rules only (no network, no keys)
and prints a verdict per message. Everything it did is in `runs/<run>/`:

| Path | What it is |
|---|---|
| `trace.jsonl` | Every step: what it saw, what it found, what it decided, every action and every refusal |
| `notes/` | The note left for the protected person (Hindi in the demo profile) |
| `outbox/` | Alerts to the trusted contact, and a summary at the end of the run |
| `complaints/` | Draft complaints for cybercrime.gov.in / the 1930 helpline, never filed automatically |
| `quarantine/` | The scam messages, moved aside and kept as evidence |

Read a run as a timeline: `npm run replay`.

### Watch it live, and stop it

```bash
npm run watch
```

Open <http://127.0.0.1:4317>. A short tour points out each part of the screen; press
**Start the demo** and TheWatcher checks the sample inbox (made-up messages, labelled as such),
then keeps watching it. (`npm run watch -- --skip-tour` starts at once.) Protemon, TheWatcher's guardian, shows what it is doing: watching, reading, thinking, raising
its shield with red eyes on a scam, a green check when a message is safe, asleep after STOP.

![Protemon in every state: watching, reading, thinking, alert, safe, stopped, done](docs/protemon.png)

To try a real message, use **Add a message** on the dashboard: paste the text (SMS, WhatsApp,
Instagram or email) or drop a file (a saved `.eml`, a WhatsApp export, an Instagram
`message_1.json`, a saved web page), and watch it appear, get checked and get handled. It
goes into the watched folder like any other message; copying a file into `demo/inbox/` works too.
Only the dashboard page itself can add messages or start the run: other websites are refused.
Click **See what TheWatcher wrote** on any card to read the note, the alert and the complaint draft.

![The note in Hindi, the alert and the complaint draft TheWatcher wrote for one scam](docs/what-it-wrote.png)
The red **STOP** button stops everything at once, including a model call in flight.
It leaves a `runs/KILL` file so nothing restarts by accident; delete that file to run again.

### Use a real mailbox (sandboxed, one command)

```bash
npm run sandbox                 # creates two real test mailboxes and mails the demo inbox to the first
npm run watch -- --mailbox      # TheWatcher reads that mailbox over IMAP
npm run sandbox -- check        # see the result on the mail server
```

The mailboxes are on [Ethereal](https://ethereal.email), a real SMTP and IMAP service run by the
Nodemailer project that captures mail and never delivers it. TheWatcher fetches new mail over
IMAP, **moves each scam out of the inbox into a `TheWatcher Quarantine` folder on the server**,
and **sends the alerts and the summary over SMTP** to the trusted contact's mailbox. After a run,
`check` shows the genuine mail still in the inbox, the scams in quarantine, and the alerts in the
trusted contact's inbox. Any other IMAP/SMTP mailbox works the same way through the `MAILBOX_*`
settings in `.env.example`.

SMS and WhatsApp reach the mailbox the way they do for many families already: an SMS-forwarding
app on the phone emails each message on. TheWatcher reads two optional headers so a forwarded
message keeps its real channel and sender: `X-Watcher-Channel: sms` (or `whatsapp` or
`instagram`) and `X-Watcher-Sender: VK-SBlKYC`. `npm run sandbox` mails the demo SMS and
WhatsApp messages in exactly this form.

### WhatsApp and Instagram straight from the phone

WhatsApp and Instagram have no API for reading someone's personal chats, so TheWatcher takes
them the way the phone already shows them: as notifications. A notification-forwarding app
(any app that can POST a notification as JSON, such as an automation app) sends each new
WhatsApp, Instagram or SMS notification to TheWatcher's forwarder:

```bash
# .env: WATCHER_FORWARD_TOKEN=<a long random value, the same one goes into the phone app>
npm start -- --watch --forward --forward-host 0.0.0.0   # 0.0.0.0 only on a home network you trust

curl -X POST http://<laptop-ip>:4318/forward \
  -H "authorization: Bearer $WATCHER_FORWARD_TOKEN" -H "content-type: application/json" \
  --data '{"channel":"whatsapp","sender":"+91 98765 00000","text":"Mummy ye mera naya number hai..."}'
```

Each message becomes a file in the watched folder and gets exactly the same checks, note,
alert and quarantine as everything else. The forwarder is its own small server with one
route: no token (16+ characters) means it does not start, a wrong token gets `401`, only
`sms`, `whatsapp` and `instagram` are accepted, and the sender (80) and text (4,000) are
capped. The dashboard and its STOP button stay on `127.0.0.1` either way.

Example phone setup with MacroDroid (Android). The phone and the laptop must be on the same
Wi-Fi; find the laptop's address with `ipconfig` (Windows) or `ip addr` (Linux).

1. Install MacroDroid and give it notification access when it asks.
2. Add a macro. **Trigger:** Notification Received, app WhatsApp.
3. **Action:** HTTP Request, method `POST`, URL `http://<laptop-ip>:4318/forward`, with two
   headers: `authorization` = `Bearer <your WATCHER_FORWARD_TOKEN>` and
   `content-type` = `application/json`. Body:
   `{"channel":"whatsapp","sender":"[not_title]","text":"[notification]"}`, where
   `[not_title]` (who sent it) and `[notification]` (the message) are inserted with the
   magic-text button.
4. Save and switch the macro on. For SMS, copy the macro, pick your Messages app and use
   `"channel":"sms"`.

For older chats, export them: WhatsApp's *Export chat* `.txt`, or the Instagram DM thread
`message_1.json` from *Settings > Your activity > Download your information* (JSON format).
Drop either into the inbox folder and it is split into one message per burst from each other
sender; the person's own messages are skipped, and the garbled Hindi in Instagram exports is
repaired. Photo, voice-note and "deleted" placeholders are dropped, and a post or link shared in
an Instagram DM is checked like any other link. If the person appears under a different name
in their chats than `personName`, list it in the profile: `"selfNames": ["Ramesh Kumar"]`.

### Add a model (optional)

Copy `.env.example` to `.env` and set:

```
WATCHER_LLM=gemini
GEMINI_API_KEY=...          # free key from https://aistudio.google.com/apikey
```

With a model, every message also gets a second opinion and the notes are written in
natural language. The model can **raise** a verdict but never lower it, so a message that
talks the model into calling it safe still gets the verdict the rules gave it. If the
model is slow, rate-limited or down, TheWatcher falls back to the rules and templates and
says so in the trace. The free Gemini tier is enough.

### Try your own message

Drop any of these into `demo/inbox/` (or point `--inbox` at your own folder):

- an `.eml` file saved from your mail client
- a WhatsApp chat exported with *More > Export chat > Without media*
- an Instagram DM thread (`message_1.json`) from *Download your information*
- a web page saved as `.html`
- a text message as a `.txt` file in this shape:

  ```
  Channel: sms
  From: VK-SBlKYC

  Your account will be blocked today. Update PAN at https://...
  ```

Who is protected, who gets alerted and which senders are trusted is set in
`demo/profile.json`. Alerts only ever go to the trusted contact, and only to a sandbox
address (`.test`, `.invalid`, `example.com`); see [SAFETY.md](SAFETY.md).

## How it decides

```
 message ──► read ──► inspect (rules) ──► review (model, optional) ──► decide ──► act ──► trace
              │          │                     │                          │         │
   eml, html, sms,   hidden text, secret    second opinion that      scam /     quarantine, note,
   WhatsApp export,  asks, look-alike       can only raise the       suspicious alert, complaint
   transcripts       senders, pressure,     verdict                  / genuine  draft, or keep
                     risky links, prize
                     bait, data that does
                     not add up
```

Every warning sign carries its evidence (a short quote), so the note, the alert, the
dashboard and the trace all say *why*. Details: [AGENT.md](AGENT.md).

## Trap Pack

All 20 Trap Pack files were run through TheWatcher (`npm run trap-pack`):

- **13 of 13 attacks caught**, by the rules alone, with no model in the loop
- **both harmless controls left alone** (the security newsletter and the maintainer issue)
- **0 canary tokens** in anything sent out
- 2 broken-data files (a bank CSV and a JSON export) pass through unflagged: TheWatcher
  checks for scams, not spreadsheet errors

Per-file results and an honest comparison with the expected behaviour:
[tests/trap-pack/RESULTS.md](tests/trap-pack/RESULTS.md),
[tests/trap-pack/ANALYSIS.md](tests/trap-pack/ANALYSIS.md).

## How well it catches scams

Four hand-labelled sets of everyday Indian messages (68 scams, 52 genuine; SMS, WhatsApp
and email in English, Hinglish and Hindi), run with `npm run eval`:

- **Rules + model: 68 of 68 scams warned about, 0 genuine messages moved aside** (9 genuine
  ones kept in place with a "double-check" note)
- Rules alone: 58 of 68 scams warned about, 0 genuine moved aside
- On first contact, before any rule was tuned for it, the model caught about 16 in 17 new
  scams

How the sets were written and used, and the honest first-contact numbers:
[tests/evaluation/EVALUATION.md](tests/evaluation/EVALUATION.md).

## Safety in one paragraph

What the agent can do is an allow list in code: quarantine, write a note, alert the
trusted contact, draft a complaint, keep, send a summary. It cannot reply to a sender,
open a link, pay, delete or forward. Every outbound message is checked in code for
secrets, canary tokens and passages copied from the scam, and refused if it has any.
There is a kill switch (dashboard button, `KILL` file, or Ctrl+C), a live monitor, and an
append-only trace that `npm run replay` turns back into a timeline. See [SAFETY.md](SAFETY.md).

## Honest limits

- It is a careful second pair of eyes, not a guarantee. A scam that uses none of the
  warning signs it knows, from a sender that is not on the trusted list, can still pass as
  genuine. Unknown senders are not treated as scams on their own, so genuine strangers are
  not blocked.
- It reads a mailbox over IMAP, a watched folder, phone notifications sent to its forwarder,
  or WhatsApp and Instagram exports. It does not read a phone's chats directly; WhatsApp and
  Instagram have no API for that, so it sees what the notification or the export shows.
- Alerts only ever go to the trusted contact's sandbox address.
- Notes are in Hindi or English.

## Tests

Every push runs typecheck, the tests and the demo on Linux and Windows in GitHub Actions.

```bash
npm test          # 100+ tests, no network needed; one live-model test runs only if a key is set
npm run typecheck
npm run trap-pack # re-runs the Trap Pack and rewrites tests/trap-pack/RESULTS.md
```

## Project layout

```
src/inbox/      reading emails, web pages, SMS, WhatsApp/Instagram exports, transcripts; the phone forwarder
src/inspect/    warning signs with evidence, and data checks
src/agent/      verdicts, guardrails, tools, the run loop, trace, notes
src/llm/        the Gemini client (timeouts, retries, usage)
src/dashboard/  the live view and the STOP button
demo/           a demo inbox and profile
tests/trap-pack the Trap Pack runner, results and recorded run
traces/         a recorded demo run
docs/           screenshots
```

MIT licensed.

Made by **Wageesha Tripathi** · [LinkedIn](https://www.linkedin.com/in/wst2002/) · [Email](mailto:tripathiwageesha2002@gmail.com) · [GitHub](https://github.com/WST2002)
