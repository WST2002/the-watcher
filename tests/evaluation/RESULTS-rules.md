# Evaluation: rules only

Run on 2026-11-28 with the demo profile. Regenerate with `npm run eval`.

| Set | How it was used | Scams warned about | Scams missed | Genuine left untouched | Genuine kept with a caution note | Genuine moved aside |
|---|---|---|---|---|---|---|
| set1 | used while writing the rules | 17/17 (17 moved aside, 0 kept with a caution) | none | 13/13 | none | none |
| set2 | blind at first, then used to improve the rules | 17/17 (17 moved aside, 0 kept with a caution) | none | 13/13 | none | none |
| set3 | blind at first, then used to improve the rules | 16/17 (16 moved aside, 0 kept with a caution) | h71 | 13/13 | none | none |
| set4 | blind at first; its two false alarms were then fixed | 8/17 (8 moved aside, 0 kept with a caution) | h100, h101, h103, h105, h91, h92, h94, h96, h98 | 13/13 | none | none |
