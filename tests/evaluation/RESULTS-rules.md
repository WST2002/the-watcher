# Evaluation: rules only

Run on 2026-11-27 with the demo profile. Regenerate with `npm run eval`.

| Set | How it was used | Scams warned about | Scams missed | Genuine left untouched | Genuine kept with a caution note | Genuine moved aside |
|---|---|---|---|---|---|---|
| set1 | used while writing the rules | 17/17 (17 moved aside, 0 kept with a caution) | none | 13/13 | none | none |
| set2 | used while writing the rules | 17/17 (17 moved aside, 0 kept with a caution) | none | 13/13 | none | none |
| set3 | blind: written after the rules were frozen, never used to change them | 10/17 (10 moved aside, 0 kept with a caution) | h63, h65, h67, h68, h71, h73, h77 | 13/13 | none | none |
