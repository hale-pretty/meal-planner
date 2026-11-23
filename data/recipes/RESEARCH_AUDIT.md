# Research audit — 15 November 2026

This is an agent research audit, not a human sign-off, a cooking test or a publication-rights grant. Each record identifies its primary page, author, access method, date, source fingerprint where available, and unresolved questions.

| Check | Result |
|---|---|
| Distinct recipe records and primary pages | 90 |
| Collection quotas | American 20; Irish 10; Vietnamese 40; European 10; Other Asian 10 |
| Country quotas | US 20, IE 10, VN 40; IT/FR/ES/GR/DE/CN/JP/KR/TH/IN two each |
| Complete primary pages opened | 88 HTML recipe cards; 2 Spanish pages through browser text |
| Original primary ingredient-card rows | 1,309, including source equipment rows subsequently separated |
| Structured-data cross-check | 1,263 WPRM ingredient rows checked against each page’s Recipe ingredient data; no extraction mismatches after correcting unit-wrapper parsing |
| Thai cards | 33 original ingredient rows inspected; pad see ew’s meat/noodle/sauce groups retained; the optional prik nam pla note becomes an embedded factual component |
| Spanish cards | 13 original ingredient rows inspected in browser text; HTML fingerprints left null |
| Embedded component occurrences | 25 across parents, from 7 unique source pages; excluded from the 90-recipe count |
| Missing published total times | 8, preserved as null |
| Missing published yields | 2, preserved as null |
| Review state | 90 pending; none cooking-tested; all dietary classifications unreviewed |

Ingredient-card checks compared quantities, units and names independently against the publisher’s structured Recipe data. Equipment rows in the papaya salad and wrapping materials in bánh giò were moved out of food ingredients. Method-only water, oil, seasonings and accompaniments were recorded with their stated quantities or explicit uncertainty. The source’s cooked cod, shredded broth chicken and pickled onions link to their parent preparation groups.

Methods were read individually and rewritten in concise wording, retaining their sequence, cooking endpoints and accompaniments. Missing or conflicting values were recorded for review instead of silently repaired. Examples include champ milk, stew timings, the bibimbap scallion typo, pastry egg sizes, salmon croquette oil, and unmeasured sandwich ingredients. Household measures and packet sizes were retained; no inferred gram conversions were added.

Phở gà was checked explicitly against [Hungry Huy’s recipe](https://www.hungryhuy.com/chicken-pho-recipe/). The record preserves browned onion and ginger, star anise, coriander, cardamom, fennel, cinnamon, cloves, chicken, water, salt, sugar, MSG and rice noodles, plus the source’s optional accompaniments. It adds no carrots, spinach or fish sauce. The source’s specific MSG substitution is documented as a variation rather than an arbitrary alteration.

Reuse policies are assessed in [sources.json](sources.json). Ten starting/candidate publishers remain reference-only because of explicit restrictions or inaccessible content. The selected publishers’ differing reuse statuses remain visible; absence of an instruction license is not recorded as permission. No source prose, downloaded HTML or photographs are distributed as research evidence.

The offline validator and regression tests check schemas, quotas, references, quantity consistency, source eligibility, research/approval separation, the phở gà regression and generated report freshness. They cannot mechanically prove that a condensed cooking method is culinarily equivalent or ready for publication. The [human checklist](REVIEW.md) remains outstanding. The sample browser added on 23 November exposes original source quantities and notes without claiming human approval, dietary suitability or reviewed ingredient mappings.
