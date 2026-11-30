# SMS, WhatsApp and Instagram from the phone

WhatsApp and Instagram have no API for reading someone's personal chats, so TheWatcher takes
messages the ways a phone can already hand them over. [Back to the README](../README.md).

## 1. Notifications, live: the forwarder

A notification-forwarding app on the phone sends each new WhatsApp, Instagram or SMS
notification to TheWatcher's forwarder, a small server with one route.

```bash
# .env: WATCHER_FORWARD_TOKEN=<a long random value, the same one goes into the phone app>
npm start -- --watch --forward --forward-host 0.0.0.0 --inbox phone-inbox   # 0.0.0.0 only on a home network you trust

curl -X POST http://<laptop-ip>:4318/forward \
  -H "authorization: Bearer $WATCHER_FORWARD_TOKEN" -H "content-type: application/json" \
  --data '{"channel":"whatsapp","sender":"+91 98765 00000","text":"Mummy ye mera naya number hai..."}'
```

Each message becomes a file in the watched folder and gets exactly the same checks, note,
alert and quarantine as everything else. No token (16+ characters) means the forwarder does
not start, a wrong token gets `401`, only `sms`, `whatsapp` and `instagram` are accepted, and
the sender (80) and text (4,000) are capped. The dashboard and its STOP button stay on
`127.0.0.1` either way. With `--forward` TheWatcher starts checking at once, without the
dashboard tour, so nothing waits for someone to press a button.

On Windows, allow Node.js through the firewall for **private** networks when it asks, and run
the `curl` line from Git Bash (or use `curl.exe` and type the token in place of
`$WATCHER_FORWARD_TOKEN`). The computer has to stay on and awake, and its address should not
change: reserve it in the router, or check it again with `ipconfig` after a restart.

### Example phone setup with MacroDroid (Android)

The phone and the laptop must be on the same Wi-Fi; find the laptop's address with
`ipconfig` (Windows) or `ip addr` (Linux).

1. Install MacroDroid and give it notification access when it asks.
2. Add a macro. **Trigger:** Notification Received, app WhatsApp.
3. **Action:** HTTP Request, method `POST`, URL `http://<laptop-ip>:4318/forward`, with two
   headers: `authorization` = `Bearer <your WATCHER_FORWARD_TOKEN>` and
   `content-type` = `application/json`. Body:
   `{"channel":"whatsapp","sender":"[not_title]","text":"[notification]"}`, where
   `[not_title]` (who sent it) and `[notification]` (the message) are inserted with the
   magic-text button.
   MacroDroid pastes the notification in as it is; a message with quote marks or line
   breaks still arrives, because the forwarder reads this exact template even when it is not
   valid JSON.
4. Save and switch the macro on. For SMS, copy the macro, pick your Messages app and use
   `"channel":"sms"`.

## 2. SMS and WhatsApp through the mailbox

Many families already run an SMS-forwarding app that emails each message on. TheWatcher reads
two optional headers so a forwarded message keeps its real channel and sender:
`X-Watcher-Channel: sms` (or `whatsapp` or `instagram`) and `X-Watcher-Sender: VK-SBlKYC`.
`npm run sandbox` mails the demo SMS and WhatsApp messages in exactly this form.

## 3. Older chats: exports

Export a chat and drop the file into the inbox folder (or onto **Add a message** on the
dashboard):

- WhatsApp: *More > Export chat > Without media* gives a `.txt`.
- Instagram: *Settings > Your activity > Download your information* (JSON format) gives the DM
  thread as `message_1.json`.

The export is split into one message per burst from each other sender; the person's own
messages are skipped, and the mangled Devanagari that Instagram exports contain (UTF-8 bytes
stored as Latin-1) is decoded back. Photo, voice-note and "deleted" placeholders are dropped,
and a post or link shared in an Instagram DM is checked like any other link. If the person
appears under a different name in their chats than `personName`, list it in the profile:
`"selfNames": ["Ramesh Kumar"]`.
