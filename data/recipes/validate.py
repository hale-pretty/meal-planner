#!/usr/bin/env python3
"""Offline structural and curation checks for the standalone recipe library.

No HTTP requests, app imports, database access, or automatic approvals.
"""
import argparse
from collections import Counter, defaultdict
import hashlib
import json
from pathlib import Path
import re
import sys
from urllib.parse import urlsplit

from jsonschema import Draft202012Validator, FormatChecker

ROOT = Path(__file__).resolve().parent
REPO = ROOT.parents[1]
COLLECTIONS = {"American": 20, "Irish": 10, "Vietnamese": 40,
               "European": 10, "Other Asian": 10}
COUNTRIES = {"US": 20, "IE": 10, "VN": 40, "IT": 2, "FR": 2,
             "ES": 2, "GR": 2, "DE": 2, "CN": 2, "JP": 2,
             "KR": 2, "TH": 2, "IN": 2}
COLLECTION_COUNTRIES = {"American": {"US"}, "Irish": {"IE"},
    "Vietnamese": {"VN"}, "European": {"IT", "FR", "ES", "GR", "DE"},
    "Other Asian": {"CN", "JP", "KR", "TH", "IN"}}


def read(path):
    return json.loads(path.read_text(encoding="utf-8"))


def ingredients(recipe, include_components=True):
    for group in recipe["ingredient_groups"]:
        yield from group["ingredients"]
    if include_components:
        for component in recipe["components"]:
            for group in component["ingredient_groups"]:
                yield from group["ingredients"]


def catalog():
    """Read the original research baseline; later shopping coverage has its own validator."""
    entries = {}
    for name in ("V2__seed_initial_catalog.sql", "V3__seed_sample_recipes.sql"):
        path = REPO / "backend/src/main/resources/db/migration" / name
        sql = path.read_text(encoding="utf-8")
        for block in re.findall(r"INSERT INTO ingredient\s*\(code,\s*name,\s*form\)\s*VALUES(.*?);", sql, re.S | re.I):
            for code, name, form in re.findall(r"\('([^']+)'\s*,\s*'([^']+)'\s*,\s*'([^']+)'\)", block):
                entries[code] = {"name": name, "form": form}
    return entries


def validators():
    result = []
    for filename in ("recipe-1.0.0.schema.json", "sources-1.0.0.schema.json"):
        schema = read(ROOT / "schema" / filename)
        Draft202012Validator.check_schema(schema)
        result.append(Draft202012Validator(schema, format_checker=FormatChecker()))
    return result


def validate_records(records, registry):
    """Return all errors, including semantic checks not expressible in schema."""
    errors = []
    recipe_validator, source_validator = validators()
    for error in source_validator.iter_errors(registry):
        errors.append(f"sources/{'/'.join(map(str, error.path))}: {error.message}")
    publishers = {p["id"]: p for p in registry["publishers"]}
    if len(publishers) != len(registry["publishers"]):
        errors.append("Duplicate publisher IDs")
    if len(records) != 90:
        errors.append(f"Expected 90 recipes, found {len(records)}")
    for field, expected in (("collection", COLLECTIONS), ("country_code", COUNTRIES)):
        actual = dict(Counter(r[field] for r in records))
        if actual != expected:
            errors.append(f"Incorrect {field} quotas: {actual}")
    for field in ("id", "name"):
        if len({r[field].casefold() for r in records}) != len(records):
            errors.append(f"Duplicate recipe {field}")
    urls = [r["source"]["url"].rstrip("/") for r in records]
    if len(set(urls)) != len(urls):
        errors.append("Multiple recipes use the same primary page; verify distinct preparations")
    existing = catalog()
    for recipe in records:
        rid = recipe["id"]
        schema_errors = list(recipe_validator.iter_errors(recipe))
        for error in schema_errors:
            errors.append(f"{rid}/{'/'.join(map(str, error.path))}: {error.message}")
        if schema_errors:
            continue
        if recipe["country_code"] not in COLLECTION_COUNTRIES.get(recipe["collection"], set()):
            errors.append(f"{rid}: country/collection mismatch")
        if not rid.startswith(recipe["country_code"].lower() + "-"):
            errors.append(f"{rid}: ID country prefix mismatch")
        source = recipe["source"]
        publisher = publishers.get(source["publisher_id"])
        if publisher is None or publisher["status"] != "selected":
            errors.append(f"{rid}: missing or reference-only publisher")
        elif publisher["reuse_policy"]["status"] in ("permission-required", "inaccessible"):
            errors.append(f"{rid}: publisher requires unavailable permission or access")
        else:
            expected_reuse = {
                "cc-by-nc-sa-4.0": "cc-by-nc-sa-4.0",
                "rewritten-with-attribution": "rewritten-with-attribution",
                "no-instruction-license-found": "original-factual-summary-no-license-granted",
            }[publisher["reuse_policy"]["status"]]
            if source["instruction_reuse_status"] != expected_reuse:
                errors.append(f"{rid}: reuse assessment differs from registry")
            if urlsplit(source["url"]).hostname != urlsplit(publisher["website"]).hostname:
                errors.append(f"{rid}: primary URL does not belong to publisher")
        if source["instruction_reuse_status"] == "cc-by-nc-sa-4.0" and source["license_url"] != "https://creativecommons.org/licenses/by-nc-sa/4.0/":
            errors.append(f"{rid}: missing CC license attribution")
        if source["access_method"] == "html-recipe-card" and source["html_sha256"] is None:
            errors.append(f"{rid}: missing source HTML fingerprint")
        if recipe["review"]["source_check"]["checked_on"] != source["accessed_on"]:
            errors.append(f"{rid}: source/check date mismatch")
        yield_info = recipe["original_yield"]
        if (yield_info["source_value"] is None) != (yield_info["status"] == "not-stated"):
            errors.append(f"{rid}: inconsistent missing yield")
        for field in ("preparation", "cooking", "total"):
            timing = recipe["times"][field]
            if (timing["source_text"] is None) != (timing["minutes"] is None):
                errors.append(f"{rid}: missing {field} time must remain null")
        local_ids = [g["id"] for g in recipe["ingredient_groups"]]
        component_ids = [c["id"] for c in recipe["components"]]
        if len(set(component_ids)) != len(component_ids):
            errors.append(f"{rid}: duplicate embedded component")
        parent_items = list(ingredients(recipe, False))
        ids = [i["id"] for i in ingredients(recipe)]
        if len(set(ids)) != len(ids):
            errors.append(f"{rid}: duplicate ingredient ID")
        if len(set(local_ids)) != len(local_ids):
            errors.append(f"{rid}: duplicate ingredient group")
        for item in ingredients(recipe):
            q = item["quantity"]
            if q["kind"] in ("exact", "range"):
                if q["minimum"] is not None and q["maximum"] is not None:
                    if q["minimum"] > q["maximum"]:
                        errors.append(f"{rid}/{item['id']}: reversed quantity range")
                    if q["kind"] == "exact" and q["minimum"] != q["maximum"]:
                        errors.append(f"{rid}/{item['id']}: inconsistent exact quantity")
            if not item["source_quantity_text"] and q["kind"] not in ("unspecified", "unparsed"):
                errors.append(f"{rid}/{item['id']}: invented quantity")
            code = item["identity"]["catalog_code"]
            if code and code not in existing:
                errors.append(f"{rid}/{item['id']}: catalog code does not exist")
            if bool(code) != (item["identity"]["status"] == "candidate-match"):
                errors.append(f"{rid}/{item['id']}: inconsistent mapping status")
            producer = item["produced_by"]
            if producer and producer not in component_ids:
                if not producer.startswith("parent:") or producer[7:] not in local_ids:
                    errors.append(f"{rid}/{item['id']}: dangling component/output reference")
                elif item["id"].startswith(producer[7:] + "-"):
                    errors.append(f"{rid}/{item['id']}: self-referential prepared output")
        for component in recipe["components"]:
            if not any(i["produced_by"] == component["id"] for i in parent_items):
                errors.append(f"{rid}: unused embedded component {component['id']}")
            if urlsplit(component["source_url"]).hostname != urlsplit(source["url"]).hostname:
                errors.append(f"{rid}: component silently merges a different publisher")
        if not set(recipe["defining_ingredients"]) <= {i["id"] for i in parent_items}:
            errors.append(f"{rid}: defining ingredient reference is missing")
        if not {v["ingredient_id"] for v in recipe["optional_variations"]} <= {i["id"] for i in parent_items}:
            errors.append(f"{rid}: variation references a missing ingredient")
        for method in [recipe["instructions"]] + [c["instructions"] for c in recipe["components"]]:
            if [s["number"] for s in method] != list(range(1, len(method) + 1)):
                errors.append(f"{rid}: nonsequential instruction numbering")
    pho = [r for r in records if r["native_name"] == "Phở gà"]
    if len(pho) != 1:
        errors.append("Expected exactly one explicitly audited phở gà")
    else:
        names = " ".join(i["identity"]["source_name"].lower() for i in ingredients(pho[0]))
        if re.search(r"carrot|spinach", names):
            errors.append("Phở gà contains an unsupported carrot/spinach ingredient")
        for required in ("chicken", "ginger", "onion", "star anise", "coriander", "fennel", "cardamom", "cinnamon", "cloves", "phở"):
            if required not in names:
                errors.append(f"Phở gà missing its source ingredient: {required}")
    return errors


def load_library():
    manifest = read(ROOT / "manifest.json")
    paths = []
    records = []
    for entry in manifest["recipes"]:
        path = (ROOT / entry["path"]).resolve()
        if path.parent != ROOT / "records" or path.suffix != ".json":
            raise ValueError(f"Invalid record path: {entry['path']}")
        recipe = read(path)
        if recipe["id"] != entry["id"] or path.stem != recipe["id"]:
            raise ValueError(f"Manifest/path/record ID mismatch: {path}")
        paths.append(path)
        records.append(recipe)
    if len(set(paths)) != len(paths) or set(paths) != set((ROOT / "records").glob("*.json")):
        raise ValueError("Duplicate or unlisted recipe files")
    if manifest["counts"] != dict(Counter(r["collection"] for r in records)):
        raise ValueError("Manifest counts are stale")
    return records, read(ROOT / "sources.json")


def inventory(records):
    by_id = defaultdict(lambda: {"source_names": set(), "forms": set(), "catalog_candidates": set(), "recipes": set(), "ambiguities": set(), "occurrences": 0})
    for recipe in records:
        for item in ingredients(recipe):
            proposed = item["identity"]["proposed_id"]
            row = by_id[proposed]
            row["source_names"].add(item["identity"]["source_name"])
            if item["form"]:
                row["forms"].add(item["form"])
            if item["identity"]["catalog_code"]:
                row["catalog_candidates"].add(item["identity"]["catalog_code"])
            row["recipes"].add(recipe["id"])
            row["occurrences"] += 1
            if item["alternative_notes"] or "choice" in proposed:
                row["ambiguities"].add("Resolve source alternatives before mapping or dietary classification.")
            if item["quantity"]["kind"] in ("unspecified", "unparsed"):
                row["ambiguities"].add("No uniquely parsed amount; preserve source text and do not invent a conversion.")
            if item["produced_by"]:
                row["ambiguities"].add("Prepared output: follow its component/parent reference to avoid double counting purchases.")
            if item["unit"] and item["unit"].lower() not in ("g", "gram", "grams", "kg", "ml", "l", "oz", "ounce", "ounces", "lb", "lbs", "pound", "pounds", "fl oz", "fluid ounces"):
                row["ambiguities"].add("Source uses count, package, household or regional measures; no gram conversion inferred.")
    return [dict(proposed_id=key, **{k: sorted(v) if isinstance(v, set) else v for k, v in value.items()}) for key, value in sorted(by_id.items())]


def reports(records):
    inv = inventory(records)
    known = catalog()
    absent = [r for r in inv if not r["catalog_candidates"]]
    digest = hashlib.sha256("".join(json.dumps(r, sort_keys=True, ensure_ascii=False) for r in sorted(records, key=lambda r: r["id"])).encode()).hexdigest()
    gap_json = {"schema_version": "1.0.0", "catalog_size": len(known), "catalog_read_from": ["backend/src/main/resources/db/migration/V2__seed_initial_catalog.sql", "backend/src/main/resources/db/migration/V3__seed_sample_recipes.sql"], "recipe_content_sha256": digest, "proposed_identity_count": len(inv), "without_exact_catalog_candidate_count": len(absent), "identities": inv}
    index = ["# Curated recipe index", "", "90 source-backed research records. All await human approval and have not been cooking-tested.", "", "Times are the publisher’s stated totals, not promises of elapsed time; see each record’s waits, components and questions.", ""]
    for collection, count in COLLECTIONS.items():
        index += [f"## {collection} ({count})", "", "| Recipe | Native name | Country / region | Source total | Source |", "|---|---|---|---|---|"]
        for r in sorted((r for r in records if r["collection"] == collection), key=lambda r: r["name"]):
            total = r["times"]["total"]["minutes"]
            native = r["native_name"] or "—"
            location = r["country_code"] + (" / " + r["region"] if r["region"] else "")
            index.append(f"| [{r['name']}](records/{r['id']}.json) | {native} | {location} | {str(total) + ' min' if total is not None else 'not stated'} | [{r['source']['author']}]({r['source']['url']}) |")
        index.append("")
    gaps = ["# Ingredient-gap report", "", f"The library proposes **{len(inv)} identities** against the **{len(known)} seeded catalog entries**. **{len(absent)}** lack an exact candidate. These are research proposals, not catalog additions or approved substitutions.", "", "The accompanying [JSON inventory](ingredient-gaps.json) includes every source name, form, recipe occurrence, candidate and ambiguity. Counts include component batches; they are not a shopping list.", "", "## Distinctions to retain", "", "- Rice: dry versus cooked; jasmine, short-grain, glutinous and long-grain. Fresh ho fun, fresh bánh canh, dried phở, rice vermicelli and mung-bean glass noodles remain separate.", "- Meats: whole chicken, breast, thigh, bone-in pieces and cooked shredded chicken; pork belly, shoulder, mince, hock, bones, sausage and blood. Cooked outputs are not additional raw purchases.", "- Herbs: Thai basil, holy basil, Vietnamese coriander (rau răm), culantro (ngò gai), Vietnamese balm and perilla are distinct. Some source common/translated names conflict; verify the plant before mapping.", "- Sauces: light/dark/thick/Thai black soy, Maggi, fish sauce, prepared nước chấm, shrimp paste, hoisin and oyster sauce are distinct products. Coconut water/juice, milk, cream and soda are not interchangeable identities.", "- Flours: wheat, rice, tapioca, potato and corn starch; single-acting Alsa baking powder differs from generic baking powder. Packet sizes and household cup standards require source/product review.", "- Dairy and prepared foods: ricotta salata, Pecorino Romano, feta, cheddar and generic cheese; firm versus fried tofu; cooked sausage, roast pork, kimchi and pâté need ingredient/allergen review.", "- An exact candidate is only a proposal. Broader catalog forms cannot establish interchangeability or dietary suitability. Count, cup, bunch, can and ‘to taste’ quantities cannot be converted to grams without evidence.", "", "## Complete identity inventory", "", "| Proposed identity | Recipes | Existing candidate | Review flags |", "|---|---:|---|---|"]
    for row in inv:
        flags = "; ".join(row["ambiguities"])
        gaps.append(f"| `{row['proposed_id']}` | {len(row['recipes'])} | {', '.join(row['catalog_candidates']) or 'missing / distinct form'} | {flags or 'Human mapping review pending.'} |")
    return {"INDEX.md": "\n".join(index).rstrip() + "\n", "INGREDIENT_GAPS.md": "\n".join(gaps) + "\n", "ingredient-gaps.json": json.dumps(gap_json, ensure_ascii=False, indent=2) + "\n"}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--write-reports", action="store_true", help="Regenerate the readable index and ingredient inventory after validation")
    args = parser.parse_args()
    try:
        records, registry = load_library()
        errors = validate_records(records, registry)
        if errors:
            print("\n".join(errors), file=sys.stderr)
            return 1
        for name, content in reports(records).items():
            if args.write_reports:
                (ROOT / name).write_text(content, encoding="utf-8")
            elif not (ROOT / name).exists() or (ROOT / name).read_text(encoding="utf-8") != content:
                print(f"Stale/missing report: {name}; run --write-reports", file=sys.stderr)
                return 1
    except (KeyError, ValueError, OSError) as error:
        print(f"Invalid library: {error}", file=sys.stderr)
        return 1
    print("PASS: 90 recipes; all collection/country quotas, schemas, references, review guards, phở gà audit and reports checked.")
    print("Culinary equivalence, rights clearance, dietary suitability and cooking safety still require human review.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
