"""Rebuild reviewed shopping projections and migration from explicit catalog decisions.
No network access or fuzzy ingredient matching. Run validate.py afterwards.
"""
import json
from pathlib import Path
from decimal import Decimal, ROUND_HALF_UP
ROOT = Path(__file__).resolve().parents[2]
HERE = Path(__file__).resolve().parent

def load(path): return json.loads(path.read_text())
def write(path, value): path.write_text(json.dumps(value, ensure_ascii=False, indent=2) + '\n')
def sql(value):
    if value is None: return 'NULL'
    if isinstance(value, bool): return 'TRUE' if value else 'FALSE'
    if isinstance(value, (int, float)): return str(value)
    return "'" + str(value).replace("'", "''") + "'"

def quantity(item, target, split):
    q = item['quantity']; unit = (item['unit'] or '').lower().strip()
    if split or q['kind'] != 'exact' or q['minimum'] is None: return None, None
    factors = {'g': ('G', 1), 'gram': ('G', 1), 'grams': ('G', 1), 'kg': ('G', 1000),
               'oz': ('G', 28.349523125), 'ounce': ('G', 28.349523125), 'ounces': ('G', 28.349523125),
               'lb': ('G', 453.59237), 'lbs': ('G', 453.59237), 'pound': ('G', 453.59237), 'pounds': ('G', 453.59237),
               'ml': ('ML', 1), 'l': ('ML', 1000), 'liter': ('ML', 1000), 'litre': ('ML', 1000)}
    if unit in factors:
        result, factor = factors[unit]
        return float((Decimal(str(q['minimum'])) * Decimal(str(factor))).quantize(Decimal('.001'), rounding=ROUND_HALF_UP)), result
    if target == 'egg-whole' and unit in ('egg', 'eggs', 'each', 'count', 'large', '') and q['minimum'] == int(q['minimum']):
        return q['minimum'], 'EACH'
    return None, None

def build():
    catalog = load(HERE/'catalog.json'); policies = {i['code']: i for i in catalog['ingredients']}
    covered = {p['ingredientCode'] for p in catalog['products']}
    mapping = catalog['sourceMappings']; decisions = []
    for file in sorted((ROOT/'data/recipes/records').glob('*.json')):
        recipe = load(file); ingredients = []; excluded = []; missing = []; notes = []
        groups = [(None, g) for g in recipe['ingredient_groups']]
        # Prepared outputs refer to complete source batches: include raw inputs once, never buy output too.
        for component in recipe['components']:
            groups.extend((component['id'], g) for g in component['ingredient_groups'])
            notes.append('Includes one full source batch of '+component['name']+'; leftovers may remain. No unsupported portion conversion is inferred.')
        selected_choices = {}
        for component, group in groups:
            choice = group.get('choice_set')
            choice_key = (component, choice)
            skip_choice = choice and choice_key in selected_choices and selected_choices[choice_key] != group['id']
            if choice and choice_key not in selected_choices: selected_choices[choice_key] = group['id']
            for item in group['ingredients']:
                ref = (component+':' if component else 'parent:')+item['id']; identity = item['identity']['proposed_id']
                why = 'Source-supported alternate group not selected' if skip_choice else 'Optional extra excluded by default' if item['optional'] else 'Water is not purchased' if identity in ('water', 'water-hot') else 'Prepared from raw ingredients already included' if item['produced_by'] else None
                if why:
                    excluded.append({'sourceRef': ref, 'reason': why}); continue
                targets = mapping.get(identity, [])
                if not targets or any(t not in covered for t in targets):
                    missing.append({'sourceRef': ref, 'identity': identity, 'sourceText': item['source_text'], 'reason': 'No verified suitable product in the reviewed three-store catalog; no unapproved substitution.'});continue
                for code in targets:
                    amount, unit = quantity(item, code, len(targets)>1)
                    if unit and unit not in policies[code]['units']: amount, unit = None, None
                    ingredients.append({'code': code, 'name': policies[code]['name'], 'form': policies[code]['form'],
                                        'quantity': amount, 'unit': unit, 'sourceText': item['source_text'], 'sourceRef': ref,
                                        'quantityNote': 'Original source unit; confirm packs against the product label.' if amount is None else 'Mass conversion uses the international avoirdupois ounce/pound; no density or household-cup conversion.'})
        # Consumables incorrectly listed as equipment must not disappear from coverage.
        for equipment in recipe['equipment']:
            if any(t in equipment.lower() for t in ['banana lea', 'foil', 'wrapper', 'parchment']):
                missing.append({'identity': equipment, 'sourceRef':'equipment', 'sourceText':equipment,'reason':'Required disposable consumable has no reviewed purchase mapping.'})
        if any(e['reason'].startswith('Optional extra') for e in excluded):
            notes.append('Optional extras are not included in the default shopping list.')
        for (_, _), group_id in selected_choices.items():
            notes.append('Uses the first source-supported ingredient group for each alternative; other alternatives are excluded.')
        source_value = recipe['original_yield']['source_value']
        yield_text = str(source_value[-1] if isinstance(source_value,list) else source_value or 'Yield not stated')
        # Batch identity stays separate from servings. Only explicit whole serving/bowl yields support scaling.
        import re
        match = re.fullmatch(r'([1-8])\s+(?:servings?|bowls?)', yield_text, re.I)
        servings = int(match.group(1)) if match else None
        import hashlib
        decisions.append({'sourceSha256': hashlib.sha256(file.read_bytes()).hexdigest(), 'code': recipe['id'], 'status': 'archived' if missing else 'active', 'reviewedOn': catalog['reviewedOn'],
                          'reasons': missing, 'excluded': excluded, 'notes': notes,
                          'shopping': {'kind':'sample','code':recipe['id'],'name':recipe['name'],'servings':servings,'originalYield':yield_text,
                                       'ingredients':ingredients, 'notes':notes} if not missing else None})
    write(HERE/'recipes.json', {'schemaVersion':1,'reviewedOn':catalog['reviewedOn'],'recipes':decisions})
    lines = ['# Shopping coverage review', '', 'Review date: '+catalog['reviewedOn']+'. Research records remain unchanged; this is a shopping coverage review, not human approval or a cooking test.', '',
             f"{sum(d['status']=='active' for d in decisions)} active / {sum(d['status']=='archived' for d in decisions)} archived from the original 90 recipes.", '',
             '| Recipe | Decision | Missing identities / notes |','|---|---|---|']
    for d in decisions:
        lines.append('| '+d['code']+' | '+d['status']+' | '+('; '.join(sorted({m['identity'] for m in d['reasons']})) or 'All required purchases covered across supported stores; manual pack checks may apply.')+' |')
    (HERE/'COVERAGE.md').write_text('\n'.join(lines)+'\n')
    migration = ['-- Reviewed catalog expansion; source of truth: data/shopping/catalog.json.',
                 'ALTER TABLE product ADD COLUMN shopping_active BOOLEAN NOT NULL DEFAULT FALSE;',
                 "INSERT INTO retailer(code,name,website_url) VALUES ('asia-market','Asia Market','https://www.asiamarket.ie') ON CONFLICT(code) DO NOTHING;"]
    for i in catalog['ingredients']:
        migration.append('INSERT INTO ingredient(code,name,form) VALUES ('+','.join(sql(i[k]) for k in ['code','name','form'])+') ON CONFLICT(code) DO NOTHING;')
    for p in catalog['products']:
        migration.append('INSERT INTO product(ingredient_id,retailer_id,name,product_url,pack_label,pack_quantity,pack_unit,verified_on,ingredient_reviewed_on,shopping_active) SELECT i.id,r.id,'+','.join(sql(p[k]) for k in ['name','productUrl','packLabel','packQuantity','packUnit','verifiedOn','verifiedOn'])+',TRUE FROM ingredient i CROSS JOIN retailer r WHERE i.code='+sql(p['ingredientCode'])+' AND r.code='+sql(p['retailerCode'])+' ON CONFLICT(retailer_id,product_url) DO UPDATE SET name=EXCLUDED.name,pack_label=EXCLUDED.pack_label,pack_quantity=EXCLUDED.pack_quantity,pack_unit=EXCLUDED.pack_unit,verified_on=EXCLUDED.verified_on,ingredient_reviewed_on=EXCLUDED.ingredient_reviewed_on,shopping_active=TRUE;')
    migration_path = ROOT/'backend/src/main/resources/db/migration/V4__reviewed_shopping_catalog.sql'
    migration_text = '\n'.join(migration)+'\n'
    if migration_path.exists() and migration_path.read_text() != migration_text:
        raise ValueError('V4 is immutable once created. Add a new migration for catalog changes; do not overwrite applied history.')
    if not migration_path.exists(): migration_path.write_text(migration_text)
    print('Active:',sum(d['status']=='active' for d in decisions),'Archived:',sum(d['status']=='archived' for d in decisions))
if __name__ == '__main__': build()
