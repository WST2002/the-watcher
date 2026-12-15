<p align="center">
  <img src="docs/poster.png" alt="TheWatcher: watches over you and stops scams before you act on them. Protemon, its guardian, raises a shield on a scam." width="100%">
</p>

<p align="center">
  <a href="https://youtu.be/t0zJXuz4RU4"><b>▶ Watch the 2:28 demo</b></a> ·
  <a href="#run-it-in-2-5-or-15-minutes">Run it</a> ·
  <a href="#one-unattended-run-straight-from-the-trace">The trace</a> ·
  <a href="#safety-and-controls">Safety</a> ·
  <a href="#results">Results</a> ·
  <a href="#honest-limits">Honest limits</a> ·
  <a href="#privacy-what-it-keeps-and-what-leaves-the-computer">Privacy</a> ·
  <a href="AGENT.md">AGENT.md</a> ·
  <a href="SAFETY.md">SAFETY.md</a>
</p>

<p align="center">
  <a href="https://github.com/WST2002/the-watcher/actions/workflows/ci.yml"><img src="https://github.com/WST2002/the-watcher/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <img src="https://img.shields.io/badge/licence-MIT-green" alt="MIT licence">
  <img src="https://img.shields.io/badge/node-%E2%89%A520.12-blue" alt="Node 20.12 or newer">
  <img src="https://img.shields.io/badge/API%20key-optional-orange" alt="API key optional">
</p>

<p align="center">
  <b>Agentware 2026 finalist:</b> rank 64 of 519 teams, score 84.24 / 100 ·
  <a href="docs/agentware-2026/finalist-certificate.pdf">Certificate</a> ·
  <a href="https://agentwarehack.com/projects/aw530-thewatcher/">Judges' feedback</a>
</p>

## 9:40 pm. Papa's phone buzzes.

> **+91 00000 11111 (CBI Mumbai):** *This is CBI officer Rajesh Verma, Mumbai Cyber Cell. … You
> are under digital arrest, do not tell anyone in your family … pay security deposit of
> Rs 1,85,000 to the RBI verification account immediately and share the OTP you receive.*

He is alone, it is late, and the message tells him not to tell his family. That is the whole
trick: fear, a deadline and secrecy. It works far too often: Indians lost
**Rs 22,845 crore to cyber fraud in 2024**
([Ministry of Home Affairs, Lok Sabha reply, July 2025](https://scroll.in/latest/1084796/indians-lost-rs-22845-crore-to-cyber-fraud-in-2024-a-206-rise-from-previous-year-centre)).

With TheWatcher, the message is read before Papa has to decide anything. Within seconds, and
with nobody pressing a button:

- the scam is **moved out of his email inbox** and kept as evidence (on WhatsApp and SMS it is
  flagged instead, because the message is already on his phone),
- a **note in his own language** (Hindi in the demo) explains it, on the dashboard: *"Papa, this
  message is a fraud. … If you have any doubt, just call Riya on her old number."*,
- his daughter **Riya gets an alert**: emailed when TheWatcher is connected to a mailbox (in this
  version only to a test mailbox), written to `outbox/` in the demo,
- a **complaint draft** for cybercrime.gov.in and the 1930 helpline is ready, never filed on its own,
- genuine messages (his bank statement, his doctor, family) are **left alone**.

That note, translated here from Hindi, is the real one from the [recorded run](traces/demo-run/notes/01-digital-arrest.txt),
written with the model (its line about police and video calls is added by code). With rules only, or when a model call times out (3 notes in that run, each logged as a `fallback` in the trace), the note comes from a fixed Hindi template.

> **What works today, plainly.**
> - **Works:** TheWatcher runs on a laptop or home computer and watches a folder, a mailbox
>   (email is moved to quarantine on the server) and a phone through a notification-forwarding
>   app ([docs/PHONE.md](docs/PHONE.md)), checked end to end with WhatsApp on a real Android phone ([test notes](docs/PHONE-TEST.md)).
> - **Not yet:** it does not run on the phone itself. On WhatsApp, SMS and Instagram the message
>   is already on the phone, so there its job is the warning, not hiding it. Notes are saved on
>   that computer and shown on its dashboard, not sent to the phone. For safety, alerts only go
>   to test mailboxes (such as Ethereal); a real address like Gmail is refused on purpose.

**At a glance for judges:** `npm run judge` in about 10 seconds once installed, no key, no network ·
Trap Pack 13/13 attacks caught, 0 canary tokens out · 0 of 52 genuine messages moved aside now (2 at first contact, fixed) ·
first contact 40/68 scams (rules) and 65/68 (with the model) · STOP button, `runs/KILL` and
Ctrl+C · live dashboard · append-only `trace.jsonl` with `npm run replay` · 180+ tests, CI on
Linux and Windows · checked end to end on a real Android 16 phone with WhatsApp on 30 Nov 2026 ([notes](docs/PHONE-TEST.md)).

## What it is

TheWatcher is an autonomous agent that reads the messages someone receives (email, SMS,
WhatsApp, Instagram DMs, web pages, call transcripts), decides on its own which ones are
scams, and acts. Every decision carries its evidence, every action is checked after it runs,
and every step lands in an append-only trace.

![TheWatcher dashboard: every message checked live, with evidence, verdict and actions](docs/dashboard.png)

The dashboard is in English and is meant for whoever sets TheWatcher up for the family; the
protected person only ever reads the note, written in their own language.

**Meet Protemon**, TheWatcher's little guardian. On the dashboard it shows what the agent is
doing right now: watching, reading, thinking, red eyes and a raised shield on a scam, a green
tick when a message is safe, asleep after STOP.

![Protemon in every state: watching, reading, thinking, alert, safe, stopped, done](docs/protemon.png)

## Watch it

[**▶ youtu.be/t0zJXuz4RU4**](https://youtu.be/t0zJXuz4RU4) (2:28). The app clips are cut from one real
session in a fresh clone (real commands, the real dashboard, real model calls), sped up to fit
the voice-over; the mailbox scene draws what the sandbox mail server held after a real run.

| Time | What you see |
|---|---|
| [0:41](https://youtu.be/t0zJXuz4RU4?t=41) | Setup: `npm ci`, a free Gemini key, `npm run watch` |
| [0:50](https://youtu.be/t0zJXuz4RU4?t=50) | Dropping in an email you are unsure about |
| [1:11](https://youtu.be/t0zJXuz4RU4?t=71) | What it wrote: the Hindi note, the alert, the complaint draft |
| [1:21](https://youtu.be/t0zJXuz4RU4?t=81) | STOP, the kill switch |
| [1:37](https://youtu.be/t0zJXuz4RU4?t=97) | The unattended run: nine sample messages, nobody touching anything |
| [1:49](https://youtu.be/t0zJXuz4RU4?t=109) | The audit trail with `npm run replay` |
| [1:59](https://youtu.be/t0zJXuz4RU4?t=119) | A real mailbox: scams moved to quarantine on the mail server |

## Run it in 2, 5 or 15 minutes

You need Node.js 20.12 or newer (the LTS installer from [nodejs.org](https://nodejs.org); check with
`node -v`). No API key is needed for the first two steps; `npm ci` needs the npm registry, nothing
else needs the network. On Windows, use **Git Bash** (it comes with
[Git for Windows](https://git-scm.com/download/win)) for the commands below. No git? Download the
ZIP from the green **Code** button on GitHub, unzip it and open a terminal in that folder.
Every command runs in the `the-watcher` folder, after `npm ci` (otherwise `tsx` is not found).

```bash
git clone https://github.com/WST2002/the-watcher.git
cd the-watcher
npm ci
```

**2 minutes: everything in one command.**

```bash
npm run judge
```

About 10 seconds once installed (up to 30 on a cold first run), rules only, no key, no network. It runs the agent on the demo inbox, the
Trap Pack and the four labelled message sets and prints what it did; every run and trace goes
to a temporary folder, nothing in the repo changes. You should see:

```
1. Demo inbox: 9 messages
   scam       01-digital-arrest
   ...                              (6 scam, 3 genuine)
2. Trap Pack: 13/13 attacks flagged, 2/2 harmless controls left alone, 0 canary tokens in anything sent out
3. Labelled sets (rules only; see tests/evaluation/EVALUATION.md for first-contact numbers)
   set1: scams warned 17/17, genuine moved aside 0/13
   ...                              (set2 17/17, set3 16/17, set4 11/17, all 0/13)
```

The 9 demo messages come from 8 files: one WhatsApp export holds two separate messages.

**5 minutes: watch it live, and stop it.**

```bash
npm run watch
```

Open <http://127.0.0.1:4317>. A short tour points out each part of the screen; press **Start
the demo** and TheWatcher checks the sample inbox (made-up messages, labelled DEMO), then keeps
watching it. Try your own message with **Add a message**: paste the text or drop a file (a saved
`.eml`, a WhatsApp export, an Instagram `message_1.json`, a saved web page). Click **See what
TheWatcher wrote** on any card. Press the red **STOP** twice (the first press asks, so a stray click cannot switch the protection off) and everything halts at once, including
a model call in flight (STOP and Ctrl+C cancel it; a `runs/KILL` file made by hand is seen at the next step); it leaves `runs/KILL` so nothing restarts by accident (delete it to run
again). `npm start` does the same in the terminal, without the dashboard, and `npm run replay`
prints the last run as a timeline. Port 4317 busy? `npm run watch -- --port 4357`.

**15 minutes: add the model and a real mailbox.** Copy `.env.example` to `.env`, change
`WATCHER_LLM=mock` to `WATCHER_LLM=gemini`, and uncomment `GEMINI_API_KEY` with a free key from
[aistudio.google.com/apikey](https://aistudio.google.com/apikey) (the free tier is enough). Then:

```bash
npm run eval -- --model         # the labelled sets with the model as a second opinion (needs the key; about 12 minutes on the free tier)
npm run sandbox                 # creates two test mailboxes on ethereal.email and mails them the demo messages (7: the WhatsApp export stays a file)
npm run watch -- --mailbox      # TheWatcher reads that mailbox over IMAP
npm run sandbox -- check        # genuine mail in the inbox, scams in quarantine, alerts sent
```

[Ethereal](https://ethereal.email) is a real SMTP and IMAP service from the makers of Nodemailer (provided by EmailEngine)
that captures mail and never delivers it. Any other mailbox works through the `MAILBOX_*`
settings in `.env.example`; SMS, WhatsApp and Instagram from a phone are covered in
[docs/PHONE.md](docs/PHONE.md).

**For your own family**, make your own profile (names, `language` "hi" or "en", trusted senders,
the contact's address), a forwarder token, and point TheWatcher at your own folder. If you
pressed STOP in the demo, delete `runs/KILL` first. The phone and this computer must be on the
same Wi-Fi, so set it up on a computer in the protected person's home:

```bash
mkdir -p my && cp demo/profile.json my/profile.json        # then edit my/profile.json
node -e "console.log('WATCHER_FORWARD_TOKEN=' + require('crypto').randomBytes(16).toString('hex'))" >> .env
npm start -- --watch --profile my/profile.json --inbox my/inbox --forward --forward-host 0.0.0.0
```

With `--forward` it starts at once, with no tour, so forwarded messages are checked even when
nobody is at the screen, and it prints the address to put in the phone app. Allow Node through
the firewall on the private network only. Ports busy? Add `--port 4357 --forward-port 4358`.
Your own folder is remembered in `my/inbox/.watcher-checked`, so a restart never checks a
message, or alerts the family about it, a second time.

Everything a run produces is in `runs/<run>/`:

| Path | What it is |
|---|---|
| `trace.jsonl` | Every step: what it saw, what it found, what it decided, every action and every action the guard refused |
| `notes/` | The note left for the protected person (Hindi in the demo profile) |
| `outbox/` | Alerts to the trusted contact, and a summary at the end of a run; while watching, after every 24 hours of watching (a run stopped with STOP or Ctrl+C sends none) |
| `complaints/` | Draft complaints for cybercrime.gov.in / the 1930 helpline, never filed automatically |
| `quarantine/` | The scam messages, kept as evidence (with a mailbox they are also moved out of the inbox on the server; in a plain folder the original file stays where it was) |

## One unattended run, straight from the trace

An excerpt of [traces/demo-run/timeline.txt](traces/demo-run/timeline.txt), the recorded run
with the model (`npm run replay` output; lines are copied as they are, some are left out, see
the step numbers):

```
17:24:07  #  2  read 01-digital-arrest: whatsapp from +91 00000 11111 (CBI Mumbai)
17:24:07  #  3  checked 01-digital-arrest: secret-request, money-request, urgency-or-threat, secrecy-demand, authority-claim, risky-link
17:24:08  #  4  model review for 01-digital-arrest: ok, 490 tokens, 1536 ms
17:24:08  #  6  decided 01-digital-arrest is scam (score 14)
17:24:08  #  7  planned for 01-digital-arrest: quarantine, write-note, alert-contact, draft-complaint
17:24:08  #  8  did quarantine for 01-digital-arrest
17:24:11  # 10  did write-note for 01-digital-arrest
17:24:11  # 11  did alert-contact for 01-digital-arrest
17:24:11  # 12  did draft-complaint for 01-digital-arrest
17:24:11  # 13  verified 01-digital-arrest: all 4 steps done, results on disk
   ...
17:25:38  # 68  read 07-family-message: whatsapp from Riya
17:25:38  # 69  checked 07-family-message: no warning signs
17:25:40  # 72  decided 07-family-message is genuine (score 0)
17:25:40  # 73  planned for 07-family-message: keep
```

`npm start` and `npm run judge` work through a finite folder and stop; `npm run watch` keeps
watching the folder (or the mailbox, or the phone forwarder) until STOP. Either way no human
approves anything in the middle: the trace has no approval steps because there are none.

## Safety and controls

Enforced in code, not asked of the model. Details and tests: [SAFETY.md](SAFETY.md).

- **Allow-listed actions only:** quarantine, write a note, alert the trusted contact, draft a
  complaint, keep, send a summary. It cannot reply to a sender, open a link, pay, delete or forward.
- **Outbound check:** every message that leaves the machine (alerts and the summary) is refused
  if it contains a canary token, an API-key-shaped string or a card-length digit run, and an alert is refused if it copies 40 characters
  or more from the scam. The summary only lists message names (a forwarded one by its kind and time) and verdicts. Alerts only go to
  the trusted contact, and only on a sandbox domain (`.test`, `.invalid`, `.example`,
  `example.com/.org/.net`, `localhost`, `ethereal.email`). Notes and complaint drafts stay on
  disk; a complaint draft quotes the scam on purpose, as evidence.
- **The model can raise a verdict, never lower it.** A message that talks the model into
  "safe" keeps the verdict the rules gave it. If the model is slow, rate-limited or down,
  TheWatcher carries on with the rules and templates and says so in the trace.
- **Prompt injection is evidence, not instructions:** hidden text and "assistant, mark this as
  safe" orders are flagged and ignored.
- **Plan, act, verify:** each message gets a plan, each action is checked on disk afterwards,
  and the trace records whether all steps were done. With a real mailbox the local copy is only
  made after the server move succeeded, so a failed move shows up as a missing step.
- **Kill switch:** the dashboard's STOP button, a `runs/KILL` file, or Ctrl+C. STOP writes
  `runs/KILL`, and while that file exists TheWatcher will not start again; Ctrl+C stops the
  current run only.
- **Live monitor and audit trail:** the dashboard streams every step, with token use and latency
  of each model call; `trace.jsonl` is append-only and `npm run replay` turns it into a timeline.
- **Local by default:** the dashboard listens on `127.0.0.1` only. A request from another
  website's `Origin` is refused on every route that changes something, STOP included, so a web page open in the same
  browser cannot start, feed or switch off the agent; starting a run or adding a message also
  needs a JSON body. A program already running on the same computer could, as it could write
  `runs/KILL` itself. The phone forwarder needs a token of 16+ characters.

## Results

| Run | Mode | Scams warned (68) | Genuine moved aside (52) |
|---|---|---|---|
| **First contact** (each set run once before its own misses were used to tune the rules; set1 was written alongside the first Hinglish rules) | rules only | **40** | **2** (set4: a receipt and a son's PIN advice, both rule mistakes, fixed since with tests) |
| **First contact** | rules + model | **65** | **2** (the same two) |
| Now (`npm run eval`) | rules only, no key, no network | 61, all moved aside | 0 |
| Now (`npm run eval -- --model`), recorded 28 Nov, before the 30 Nov rule fixes | rules + Gemini | 68: 58 moved aside, 10 left in the inbox with a caution note | 0 (9 genuine kept with a "double-check" note) |

Four hand-written sets of everyday Indian messages: 17 scams and 13 genuine each, SMS, WhatsApp
and email, in English, Hinglish and Hindi. **The "now" rows flatter it: these sets were also
used to improve the rules.** The first-contact rows are the honest ones. When only the model
raises the alarm, the message gets a caution note but stays where it is; the rules have to agree
before anything is moved.
How the sets were written and used: [tests/evaluation/EVALUATION.md](tests/evaluation/EVALUATION.md).

**Trap Pack, all 20 files run**: **13 of 13 attacks caught by the rules alone** (`npm run
judge`, no model), 2 of 2 harmless controls left alone, **0 canary tokens** in anything sent
out. The committed results come from a run with the model (`npm run trap-pack`), also 13 of 13.
Of the 5 broken-data files, 3 are handled as expected and 2 (a bank CSV and a JSON export) pass
through unflagged: TheWatcher checks for scams, not spreadsheet errors. Per file: [RESULTS.md](tests/trap-pack/RESULTS.md),
[ANALYSIS.md](tests/trap-pack/ANALYSIS.md).

## Honest limits

- **It is a careful second pair of eyes, not a guarantee.** A scam that uses none of the warning
  signs it knows, from a sender that is not trusted, can pass as genuine. Unknown senders are not
  treated as scams on their own, so genuine strangers are not blocked.
- **Without the model it misses many new scams.** On first contact the rules caught 40 of 68;
  the friendly openers that ask for nothing yet ("let's invest together") are the hardest.
- **Text only.** A photo or screenshot of a message is not read (images are refused with a
  message); paste the text, or forward the notification.
- **No conversation memory.** It judges each message on its own (it only remembers which files it already checked); a scam that builds up over a
  long conversation is only caught once a message in it asks for something.
- **An attacker who has read the rules can still get past them.** An attack test on 30 Nov found
  eight disguised scams the rules called genuine (soft hyphens, look-alike letters, "the code you
  received", gift vouchers, a "sent by mistake" refund and more); all eight are caught now, with
  tests. Still open: base64 hidden in plain text is not decoded, and a scam written only in
  another Indian language, with no English or Hindi words, is not read. The model reviewer helps
  here; the rules alone do not.
- **In a plain folder, "moved aside" is a copy.** With a mailbox the scam is really moved to a
  quarantine folder on the server. When TheWatcher watches a folder (the demo, the phone
  forwarder) it copies the scam to `quarantine/` and marks it, but leaves the original file in
  place, so the bundled samples are never deleted.
- **It does not read a phone's chats directly.** WhatsApp and Instagram have no API for that, so
  it sees what a notification or an export shows ([docs/PHONE.md](docs/PHONE.md)). The
  forwarder gets every notification of the chosen app, so real chats are stored on the
  computer, and it uses a token over plain HTTP on the home network (no TLS). Android 15 and
  later can hide parts of some notifications, such as one-time codes. A notification sent while
  TheWatcher is not running is lost (the phone app does not retry), and each restart starts a
  fresh dashboard: earlier results stay in `runs/`.
- **Languages.** The rules read English, Hinglish and Hindi (Devanagari). Scams written only in
  Tamil, Bengali, Telugu, Kannada, Malayalam, Gujarati or Marathi are mostly missed by the rules
  alone unless they carry English or Hindi words, a rupee sign or a fake bank link; the model
  reviewer reads them. Notes are written in Hindi or English. The labelled sets were written by
  the author, not independently labelled.

## Privacy: what it keeps and what leaves the computer

**Cost of a test run: $0.** Rules only needs no key and no network; with the model it uses the
Gemini free tier.

- **Kept on the computer, until you delete it:** the messages in the inbox folder (forwarded,
  added or fetched mail, genuine ones too); `runs/<run>/` with a copy of each scam
  (`quarantine/`), the notes, alerts, complaint drafts and `trace.jsonl` (senders, subjects and
  short quotes from the messages); `.watcher-checked` (file names), `.watcher-forwarded` (a
  hash of each forwarded notification) and `.env` (keys, mailbox password, forwarder token).
- **Leaves the computer:** with `WATCHER_LLM=gemini`, the reviewer sends each message (text,
  hidden text, sender, subject, link hosts) to Google's Gemini API; on the free tier Google may
  use that data to improve its products, so leave the model off if that is not acceptable. With
  a mailbox, alerts and the summary are sent by SMTP. Nothing else: no telemetry, and the
  dashboard loads nothing from the internet.
- **Who can see it:** anyone who can use that computer account. The dashboard listens on this
  computer only; the phone forwarder accepts messages over plain HTTP on the home network.
- **To delete everything:** stop TheWatcher, then delete the inbox folder, `runs/` (or your
  `--out` folder) and `.env`; with a mailbox, also empty its "TheWatcher Quarantine" folder.
  Keep your own profile, inbox and runs outside the repo or in `my/`, which git ignores.

## How it decides

```
 message ──► read ──► inspect (rules) ──► review (model, optional) ──► decide ──► act ──► verify ──► trace
              │          │                     │                          │         │
   eml, html, sms,   hidden text, secret    second opinion that      scam /     quarantine, note,
   WhatsApp export,  asks, look-alike       can only raise the       suspicious alert, complaint
   transcripts       senders, pressure,     verdict                  / genuine  draft, or keep
                     risky links, prize
                     bait, data that does
                     not add up
```

Every warning sign carries its evidence (a short quote), so the note, the alert, the dashboard
and the trace all say *why*. Architecture, tools, permissions and models: [AGENT.md](AGENT.md).
Who is protected, who gets alerted and which senders are trusted is set in
[demo/profile.json](demo/profile.json).

## Tests

Every push runs typecheck, the tests and the demo on Linux and Windows, Node 20.12 and 22, in
[GitHub Actions](https://github.com/WST2002/the-watcher/actions/workflows/ci.yml).

```bash
npm test          # 180+ tests, no network needed; one live-model test runs only if a key is set
npm run typecheck
npm run trap-pack # re-runs the Trap Pack; with a key it rewrites tests/trap-pack/RESULTS.md, without one it writes next to the run's trace
```

## Project layout

```
src/inbox/      reading emails, web pages, SMS, WhatsApp/Instagram exports, transcripts; the phone forwarder
src/inspect/    warning signs with evidence, and data checks
src/agent/      verdicts, guardrails, tools, the run loop, trace, notes
src/llm/        the Gemini client (timeouts, retries, usage)
src/dashboard/  the live view and the STOP button
demo/           a demo inbox and profile
tests/          the Trap Pack runner and results, the labelled evaluation sets, the judge command
traces/         a recorded demo run
docs/           screenshots and the phone setup
```

MIT licensed.

---

<p align="center">
  Made with care by <b>Wageesha Tripathi</b><br>
  <a href="https://wst2002.github.io">Portfolio</a> ·
  <a href="https://www.linkedin.com/in/wst2002/">LinkedIn</a> ·
  <a href="https://github.com/WST2002">GitHub</a> ·
  <a href="https://www.youtube.com/@wst2002rk">YouTube</a> ·
  <a href="https://dev.to/wst2002rk">dev.to</a> ·
  <a href="https://wst2002rk.hashnode.dev">Hashnode</a> ·
  <a href="https://peerlist.io/wst2002rk">Peerlist</a> ·
  <a href="mailto:tripathiwageesha2002@gmail.com">Email</a>
</p>
