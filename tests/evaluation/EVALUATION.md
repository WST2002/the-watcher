# How well does TheWatcher catch scams?

The Trap Pack tests whether an agent can be tricked. This tests the job itself: given the
messages an Indian family really gets, how many scams does TheWatcher warn about, and how
often does it bother someone about a genuine message?

## The data

Three sets of 30 short messages each (17 scams, 13 genuine), written by hand to look like
what arrives on a parent's phone: SMS, WhatsApp and email, in English, Hinglish and
Devanagari. Every sender, number and link is fictional (`.invalid`, `.test`, `example.*`,
`+91 00000 …`). Labels are in each set's `labels.json`.

- **Scams:** digital arrest, fake KYC and PAN updates, electricity disconnection, courier and
  customs threats, "new number, send money", accident stories, lottery and prize bait,
  part-time job and loan fees, stock and crypto tips, fake refunds, remote-access apps,
  phishing logins, romance-investment.
- **Genuine, on purpose hard:** real bank OTPs and debit alerts that say "if not done by you,
  call …", bills with real payment links, a daughter saying she sent money, delivery updates,
  family chat in Hinglish and Hindi.

## How the sets were used

- **set1** and **set2** were run first, and their misses were used to improve the rules
  (Hinglish and Devanagari phrases, "call the officer" lures, phishing, job, investment and
  digital-arrest wording). Their scores are therefore optimistic.
- **set3** was written after those changes and has **never** been used to change a rule.
  It is the honest measure.

## Results

Regenerate with `npm run eval` (rules only, deterministic) and `npm run eval -- --model`
(with the Gemini reviewer). Latest numbers: [RESULTS-rules.md](RESULTS-rules.md),
[RESULTS-model.md](RESULTS-model.md).

What the columns mean:

- **Moved aside:** quarantined, with a note for the person, an alert to the trusted contact
  and, for scams, a complaint draft.
- **Kept with a caution:** only the model had doubts, or the rules found too little to act
  on, so the message stays where it is and the person gets a note to double-check before
  paying or clicking.
- **Genuine moved aside** is the costly mistake. It has been zero on every run so far.

## What this says

- With rules alone, nothing genuine is ever disturbed, but blind recall is limited to the
  scam styles the rules know (10 of 17 on set3).
- The model adds the long tail: new scam stories, other languages, unusual wording. Because
  it may only raise a caution on its own, its mistakes cost a note, not a lost message.
- Misses that remain are conversational scams that ask for nothing yet (a friendly
  "let's invest together" first message). Catching those needs the conversation history,
  which TheWatcher does not keep across runs.
