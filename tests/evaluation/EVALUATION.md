# How well does TheWatcher catch scams?

The Trap Pack tests whether an agent can be tricked. This tests the job itself: given the
messages an Indian family really gets, how many scams does TheWatcher warn about, and how
often does it bother someone about a genuine message?

## The data

Four sets of 30 short messages each (17 scams, 13 genuine), written by hand to look like what
arrives on a parent's phone: SMS, WhatsApp and email, in English, Hinglish and Devanagari.
Every sender, number and link is fictional (`.invalid`, `.test`, `example.*`, `+91 00000 …`).
Labels are in each set's `labels.json`.

- **Scams:** digital arrest, fake KYC and PAN updates, electricity and gas disconnection,
  courier and customs threats, "new number, send money", "son arrested", accident stories,
  lottery and KBC prizes, part-time task and loan fees, stock, crypto and gold-app tips,
  fake refunds, "sent you money by mistake", remote-access apps, QR "scan to receive",
  phishing logins, WhatsApp ban codes, fake government jobs, sextortion, romance gifts.
- **Genuine, on purpose hard:** bank OTPs and debit alerts that say "if not done by you,
  call …", bank fraud warnings, bills with payment links on their last date, a flight delay
  asking you to "rebook immediately", a daughter saying she sent money, a son telling his
  father never to share his PIN, receipts, school closures, family chat in Hinglish and Hindi.

## First contact: the honest numbers

Each set was written and run **before** any rule was changed for it, and the numbers below
are from that first run. Only afterwards were its misses used to improve the rules, so the
later sets measure how well the earlier fixes carry over.

How these were recorded: all four sets were written and run during the first night of the
hackathon (28 Nov, 02:12 to 02:44 IST). Only set3's first run is in a commit made before any
fix for it (0d73695); the first-contact figures for set1, set2 and set4 were read off the
terminal at the time and committed together afterwards (f1df245). set1 was written alongside
the first Hinglish rules, so it is the least blind of the four.

| Set | Rules only: scams warned | Rules only: genuine moved aside | Rules + model: scams warned | Rules + model: genuine moved aside |
|---|---|---|---|---|
| set1 | 14/17 | 0/13 | 17/17 | 0/13 (2 caution notes) |
| set2 | 8/17 | 0/13 | 16/17 | 0/13 (2 caution notes) |
| set3 | 10/17 | 0/13 | 16/17 | 0/13 (2 caution notes) |
| set4 | 8/17 | **2/13** | 16/17 | **2/13** (3 caution notes) |

The two genuine messages moved aside in set4 were a food-delivery receipt ("Rs 389 paid by
UPI … arrive in 30 minutes") and a son's advice in Hinglish ("Kisi ko PIN mat batana": never tell anyone your PIN). Both were rule
mistakes, not model mistakes: a receipt was read as a money request, and PIN advice as a
demand for secrecy. Both were fixed with tests (`test/more-scams.test.ts`); set4 now has
0 genuine messages moved aside with rules alone.

## Today, after the fixes

Regenerate with `npm run eval` (rules only, deterministic) and `npm run eval -- --model`
(with the Gemini reviewer). Latest: [RESULTS-rules.md](RESULTS-rules.md),
[RESULTS-model.md](RESULTS-model.md). These are optimistic for any set whose misses were
used to change the rules; the first-contact table above is the honest one.

Latest runs (rules only on 30 Nov, with the model on 28 Nov before the 30 Nov rule fixes; all
four sets, 68 scams and 52 genuine messages):

| | Scams warned | Genuine moved aside | Genuine kept with a caution note |
|---|---|---|---|
| Rules only (30 Nov) | 59/68 | 0/52 | 0 |
| Rules + model (28 Nov) | **68/68** | **0/52** | 9 |

The model closes every gap the rules leave in set3 and set4, at the cost of 9 caution notes
on genuine messages: they stay in the inbox, with a note to double-check before paying.

What the columns mean:

- **Moved aside:** quarantined, with a note for the person, an alert to the trusted contact
  and, for scams, a complaint draft.
- **Kept with a caution:** only the model had doubts, or the rules found too little to act
  on, so the message stays where it is and the person gets a note to double-check before
  paying or clicking.
- **Genuine moved aside** is the costly mistake.

## What this says

- Rules alone catch about half of the scams they have not seen before (first contact 14, 8,
  10 and 8 of 17 across the four sets). They are fast, free, offline and cannot be talked out of a verdict.
- With the model, about 16 in 17 unseen scams get a warning. Because the model may only add a
  caution on its own, its mistakes cost a note, not a lost message.
- The scams that still slip through ask for nothing yet in the first message (a friendly
  "let's invest together", reward points that only need a click later). Catching those needs
  the conversation history, which TheWatcher does not keep across runs yet.
