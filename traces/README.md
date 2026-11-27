# Recorded run

`demo-run/` is one full, unattended run of `npm start` on the demo inbox with the Gemini
reviewer on (rules + model, the model-written notes are in Hindi): nine messages, six scams moved aside, three genuine messages left alone,
and a summary sent to the trusted contact at the end. No human touched it between start
and finish.

- `trace.jsonl`: the raw audit trail, one event per line
- `timeline.txt`: the same trace through `npm run replay`
- `notes/`, `outbox/`, `complaints/`, `quarantine/`: what the agent produced
