# Real phone test, 30 Nov 2026

A tester followed a written guide (the steps now in [PHONE.md](PHONE.md)) on his own devices.
[Back to the README](../README.md).

- **Computer:** a Linux laptop, Node.js 22.22.1, TheWatcher with rules only (no model key).
- **Phone:** Xiaomi 2312DRA50I, Android 16, WhatsApp, MacroDroid (free version), same Wi-Fi.
- **Macro:** trigger *Notification Received* for WhatsApp; action *HTTP Request* (POST) to the
  forwarder with the token header and the JSON body from PHONE.md.

## What happened

- A scam WhatsApp sent from a second phone ("send 15,000 urgently, don't tell Papa", written in Hinglish, from a new
  number) reached the laptop within seconds and was marked **scam** (score 9) with four quoted
  reasons; it was flagged (the message stays on the phone), a Hindi note and a complaint draft were written, and the alert for
  the trusted contact was written to `outbox/`.
- A normal message from the same phone was marked **genuine** (score 0) and left alone.
- The self-check with `curl` returned `queued`, and a wrong token returned `401`.
- In a second, live run the dashboard showed both test messages arriving.

## What it found, and what changed

| Found | Change |
|---|---|
| The macro forwards every WhatsApp chat, so real chats are stored on the computer | Privacy warning at the top of the MacroDroid steps and in the README's honest limits |
| Group chats arrive as "Group (64 messages): Name" | Stored as "Name (in Group)", cut to 80 characters |
| Which WhatsApp to pick when a dual-app copy is listed | Said in the steps |
| The phone's "Danger" screen and MacroDroid's adverts | Said in the steps |
| The token travels over plain HTTP on the home network | Said in the steps and the honest limits: use a fresh token, change it after a test |
| The same notification arrived three times | A notification reposted within two hours is checked once |
| A quote mark or line break could break the JSON body | The forwarder reads the MacroDroid template even when it is not valid JSON |

Not tested on that phone: SMS and Instagram notifications, Android's hiding of one-time codes,
and the model reviewer.
