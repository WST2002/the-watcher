# Evaluation: rules + gemini-3.5-flash-lite reviewer (fallback gemini-3.1-flash-lite)

Run on 2026-11-28 with the demo profile. Regenerate with `npm run eval -- --model`.

| Set | How it was used | Scams warned about | Scams missed | Genuine left untouched | Genuine kept with a caution note | Genuine moved aside |
|---|---|---|---|---|---|---|
| set1 | used while writing the rules | 17/17 (17 moved aside, 0 kept with a caution) | none | 11/13 | h19, h27 | none |
| set2 | blind at first, then used to improve the rules | 17/17 (17 moved aside, 0 kept with a caution) | none | 12/13 | h48 | none |
| set3 | blind at first, then used to improve the rules | 17/17 (16 moved aside, 1 kept with a caution) | none | 11/13 | h79, h80 | none |
| set4 | blind at first; its two false alarms were then fixed | 17/17 (8 moved aside, 9 kept with a caution) | none | 9/13 | h110, h111, h115, h116 | none |
