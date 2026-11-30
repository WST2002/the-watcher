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
  --data '{"channel":"whatsapp","sender":"+91 98765 00000","text":"Mum, this is my new number, send money urgently..."}'
```

Each message becomes a file in the watched folder and gets exactly the same checks, note,
alert and quarantine as everything else. No token (16+ characters) means the forwarder does
not start, a wrong token gets `401`, only `sms`, `whatsapp` and `instagram` are accepted, and
the sender is cut at 80 characters and the text at 4,000 (cut, not refused; only a body over 200 KB is refused); photo, voice-note
and sticker notifications, "2 new messages", deleted-message and call notices are skipped because they have no message to check. The dashboard and its STOP button stay on
`127.0.0.1` either way. With `--forward` TheWatcher starts checking at once, without the
dashboard tour, so nothing waits for someone to press a button. It prints the address the
phone should use (for example `http://192.168.1.7:4318/forward`); other ports with
`--port` and `--forward-port`. A restart does not check old messages again: the folder keeps a
`.watcher-checked` list.

On Windows, allow Node.js through the firewall for **private** networks when it asks. The
token lives in `.env`, not in your shell: in Git Bash run `export $(grep ^WATCHER_FORWARD_TOKEN .env)`
before the `curl` line (write the token in `.env` without quotes). In PowerShell, use
`Invoke-RestMethod -Method Post -Uri http://<laptop-ip>:4318/forward -Headers @{ authorization = 'Bearer <token>' } -ContentType 'application/json' -Body '{"channel":"sms","sender":"Test","text":"Share the OTP now"}'`. Windows PowerShell 5.1 and Git Bash can both turn Hindi and emoji into `????`; put such a
body in a UTF-8 file and send it with curl `--data-binary @file.json`, or in PowerShell pass
`-Body ([Text.Encoding]::UTF8.GetBytes($json))`. The real phone app sends UTF-8 and is not affected. The computer has to stay on and awake, and its address should not
change: reserve it in the router, or check it again with `ipconfig` after a restart.

**Read this first.** The forwarder receives *every* notification of the app you pick, not
only the scams: real chats, group names, sender names and message text are saved as plain-text
files in the inbox folder on that computer. Without a model key nothing leaves your Wi-Fi (with one, each message also goes to the Gemini API;
see the README's privacy section). Treat that folder as private, delete it after a test, and for a test prefer a spare phone. The request travels over
plain HTTP on your home network, so anyone on the same Wi-Fi could read the token and the messages: use a fresh
token, and change it after a test. The demo profile alerts `riya@family.test` and writes notes
for "Papa"; for a real family, use your own profile (`--profile`, see the README).

### Example phone setup with MacroDroid (Android)

The phone and the laptop must be on the same Wi-Fi; find the laptop's address with
`ipconfig` (Windows) or `ip addr` (Linux). Checked end to end on 30 Nov 2026 on an Android 16
phone (Xiaomi) with the free MacroDroid and a Linux laptop.

1. Install MacroDroid and give it notification access when it asks. Some phones (Xiaomi, for
   one) show a red "Danger" screen with a tick box and a 9-second timer first; that is the
   phone's own warning about notification access. The free version shows adverts and a
   "days remaining" notice; wait for the advert to finish.
2. Add a macro. **Trigger:** Notification Received. Untick "All applications" and pick only
   WhatsApp (`com.whatsapp`). If the list shows two WhatsApp entries, the second one with a
   badge is a dual-app copy: pick the one the person actually uses.
3. **Action:** HTTP Request, method `POST`, URL `http://<laptop-ip>:4318/forward`, with two
   headers: `authorization` = `Bearer <your WATCHER_FORWARD_TOKEN>` and
   `content-type` = `application/json`. Body:
   `{"channel":"whatsapp","sender":"[not_title]","text":"[notification]"}`, where
   `[not_title]` (who sent it) and `[notification]` (the message) are inserted with the
   magic-text button.
   MacroDroid pastes the notification in as it is; a message with quote marks or line
   breaks still arrives, because the forwarder reads this exact template even when it is not
   valid JSON. Type the headers in their own fields, not into the URL. Group chats arrive as
   "Group (64 messages): Riya" and are stored as "Riya (in Group)"; when the phone posts the
   same notification again, the forwarder checks it only once.
   If TheWatcher is not running when a notification arrives, that message is not checked:
   MacroDroid does not retry, so keep the computer on and TheWatcher running.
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
- Instagram: *Accounts Center > Your information and permissions > Download your information*
  (JSON format; some versions say *Export your information*) gives the DM
  thread as `message_1.json`.

The export is split into one message per burst from each other sender; the person's own
messages are skipped, and the mangled Devanagari that Instagram exports contain (UTF-8 bytes
stored as Latin-1) is decoded back. Photo, voice-note and "deleted" placeholders are dropped,
and a post or link shared in an Instagram DM is checked like any other link. If the person
appears under a different name in their chats than `personName`, list it in the profile:
`"selfNames": ["Ramesh Kumar"]`.
