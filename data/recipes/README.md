# Curated recipe library

Source-backed research dataset, version **1.0.0**, accessed **15 November 2026**. Its initial curation was standalone. Since **23 November 2026**, the app exposes these records through **Browse sample recipes** on the main meal preferences form.

Sample browsing preserves original quantities, yields, recipe notes, source links and embedded accompaniments. The main cuisine, optional dish name, meal type and cooking-time preferences select sample matches. Unverified diet/exclusion requests return an explanatory empty result. It makes no diet or exclusion guarantees and does not scale quantities or create retailer shopping lists before ingredient mappings are reviewed. No database migration or ingredient-policy expansion was needed; Gradle packages the manifest and 90 records directly from this directory.

| Collection | Records | Countries |
|---|---:|---|
| American | 20 | US |
| Irish | 10 | IE |
| Vietnamese | 40 | VN |
| European | 10 | IT, FR, ES, GR, DE — two each |
| Other Asian | 10 | CN, JP, KR, TH, IN — two each |
| Total | **90** | |

Start with the [readable index](INDEX.md), [publisher registry](sources.json), [ingredient-gap report](INGREDIENT_GAPS.md), and [human-review checklist](REVIEW.md). Individual records live in `records/`; `manifest.json` lists exactly the included files. The versioned schemas are in `schema/`.

## Research and reuse

Every primary recipe page was opened individually and its full ingredient card and method inspected. Search snippets were not used as recipe verification. The two Spanish pages were inspected through browser text because direct downloads returned 403; their HTML fingerprints remain null. Other primary records include SHA-256 fingerprints of the HTML inspected. These identify a research snapshot, not a guarantee that a live page will never change. Downloaded HTML, article text, photographs and original method prose are not checked in.

Instructions were written afresh from cooking facts. Ingredient combinations follow one selected author’s preparation. Where the parent links to necessary sauces, pickles or fillings, those same publisher’s components are embedded inside the parent and do not count as extra recipes. Purchased prepared foods explicitly used by the source remain prepared inputs; this is not a from-scratch manufacturing specification for every packaged product.

The registry contains 13 selected publishers and 10 reference-only assessments. Budget Bytes, Viet World Kitchen and other publishers with explicit republication restrictions are reference-only; permission was not requested or obtained. Inaccessible RTÉ material was excluded. Named bylines, cooking context and recipe completeness were checked; no explicitly AI-created source recipe was selected. This does not independently certify how each publisher produced its content.

`original-factual-summary-no-license-granted` means no instruction license was found in the inspected policy/footer, and the record contains our own factual summary. It does **not** mean the publisher granted republication permission or that rights are cleared. Reuse assessment remains part of human review. Spend With Pennies and David Lebovitz provide guidance for rewritten, attributed adaptations. Just One Cookbook’s two adapted records carry **[CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/)** under its [content policy](https://www.justonecookbook.com/content-permissions/); retain attribution and the noncommercial/share-alike restrictions for those records. No uniform commercial license is asserted for this collection.

## Reading a record

- `country_code` identifies the chosen culinary version. It is not proof of historical invention, nor the author’s nationality. Unsupported regions remain null.
- `original_yield.source_value` preserves the source value, including ranges or missing yields. It is not normalized to an invented serving count.
- Card times retain their original ISO duration and parsed minutes. Separate resting/marinating notes and method durations identify omitted waits. A missing time is null, never zero. Published totals are not silently recalculated. Optional alternatives may take different times.
- Each ingredient retains its quantity text, source name, structured exact/range quantity where unambiguous, source unit, form, preparation notes and optionality. `unspecified` and `unparsed` quantities require review before scaling. Source-supplied secondary measures remain in the quantity text or preparation notes; they are not our conversions. Household cup standards are not assumed.
- Proposed ingredient IDs are independent of the app catalog. An existing `catalog_code` is only a candidate for review. Alternative choices and source-name ambiguities must be resolved before shopping, nutrition or dietary classification.
- `produced_by` links a prepared input to an embedded component, or `parent:gN` to an earlier group in that record. This prevents treating poached cod, shredded broth chicken or pickled onions as extra raw purchases.
- Components preserve their original batch quantities and yields. Make the batch and use the amount needed by the parent; do not add full component-batch yields to parent servings. Parent card times generally exclude component preparation. Some pickles require several days.
- Equipment and wrapping materials are separate from food ingredients where the source mistakenly placed them in its ingredient card.
- Defining ingredient IDs point to source ingredients in that record. Required source ingredients remain recorded even when their placement or amount is unclear; those questions must be resolved by a reviewer.

All records are `research-checked`, **pending human review**, **not cooking-tested**, with dietary flags left null. Published inconsistencies are listed in `review.unresolved_questions`. Review includes food handling and doneness, especially raw-pork meatballs, pickling, egg doneness and salmon temperatures. The explicit phở gà audit retains this source’s chicken, browned onion/ginger, spice blend and optional accompaniments; it adds no carrots, spinach or fish sauce.

## Validate offline

Use Python 3.9 or newer. A separate environment keeps validation dependencies out of the app:

```sh
python3 -m venv /tmp/meal-recipe-validation
/tmp/meal-recipe-validation/bin/python -m pip install -r data/recipes/requirements-validation.txt
/tmp/meal-recipe-validation/bin/python data/recipes/validate.py
/tmp/meal-recipe-validation/bin/python -m unittest discover -s data/recipes -p 'test_*.py'
```

Validation itself makes no network requests. It checks both schemas, formats, quotas, distinct IDs/names/primary pages, source eligibility, component/output references, quantities, review guards, the phở gà ingredient regression and report freshness. Its structural checks cannot establish culinary equivalence, legal clearance or food safety. Those remain explicit human checklist items.

After editing records, regenerate reports with `validate.py --write-reports`. The gap report reads the 28 seeded ingredient entries directly from existing migrations, without modifying them. Its content fingerprint catches stale reports. The schema intentionally forbids automatic approval and dietary assertions in this research version; a later reviewed release must deliberately change that workflow.
