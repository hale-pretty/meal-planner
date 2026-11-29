"""Offline shopping integrity checks, separate from original 90-record research quotas."""
import json
from pathlib import Path
from urllib.parse import urlparse
import hashlib
ROOT = Path(__file__).resolve().parents[2]
HERE = Path(__file__).resolve().parent

def validate():
    catalog = json.loads((HERE/'catalog.json').read_text())
    decisions = json.loads((HERE/'recipes.json').read_text())['recipes']
    records = {r['id']: r for p in (ROOT/'data/recipes/records').glob('*.json') for r in [json.loads(p.read_text())]}
    policies = {i['code']:i for i in catalog['ingredients']}
    assert len(policies) == len(catalog['ingredients']), 'Duplicate ingredient code'
    hosts = {'tesco':'www.tesco.ie', 'dunnes':'www.dunnesstoresgrocery.com','asia-market':'www.asiamarket.ie'}
    products = set(); covered = set()
    for p in catalog['products']:
        assert p['ingredientCode'] in policies, p
        u = urlparse(p['productUrl'])
        assert u.scheme == 'https' and u.netloc == hosts[p['retailerCode']] and not u.query and not u.fragment, p
        assert (p['retailerCode'],p['productUrl']) not in products, 'Duplicate product'
        products.add((p['retailerCode'],p['productUrl']));covered.add(p['ingredientCode'])
        assert p['evidence'] and p['verifiedOn'] <= catalog['reviewedOn']
        assert (p['packQuantity'] is None and p['packUnit'] is None) or (p['packQuantity'] > 0 and p['packUnit'] in ['G','ML','EACH'])
    assert {d['code'] for d in decisions} == set(records) and len(decisions) == len(records), 'Review every original recipe exactly once'
    assert any(d['status']=='active' for d in decisions), 'No shop-ready recipe'
    for d in decisions:
        assert d['sourceSha256'] == hashlib.sha256((ROOT/'data/recipes/records'/(d['code']+'.json')).read_bytes()).hexdigest(), 'Source changed after shopping review'
        assert d['reviewedOn'] and d['status'] in ('active','archived')
        if d['status']=='archived':
            assert d['reasons'] and d['shopping'] is None;continue
        assert not d['reasons']
        s=d['shopping'];assert s['code']==d['code'] and s['kind']=='sample' and s['ingredients']
        assert s['servings'] is None or (isinstance(s['servings'],int) and 1 <= s['servings'] <= 8)
        r=records[d['code']]
        refs={(component['id']+':' if component else 'parent:')+i['id']:i for component,groups in [(None,r['ingredient_groups'])]+[(c,c['ingredient_groups']) for c in r['components']] for g in groups for i in g['ingredients']}
        handled={x['sourceRef'] for x in d['excluded']}
        for i in s['ingredients']:
            assert i['code'] in covered and i['sourceRef'] in refs and refs[i['sourceRef']]['source_text']==i['sourceText'], i
            assert i['sourceRef'] not in {x['sourceRef'] for x in d['excluded']}
            assert (i['quantity'] is None and i['unit'] is None) or (isinstance(i['quantity'],(int,float)) and i['quantity']>0 and i['unit'] in policies[i['code']]['units']), i
            handled.add(i['sourceRef'])
        assert handled == set(refs), 'Unaccounted source ingredients: '+d['code']
    print(f"PASS: {len(records)} decisions, {sum(d['status']=='active' for d in decisions)} active recipes, {len(policies)} reviewed policies, {len(products)} products across three retailers.")
    return catalog, decisions
if __name__=='__main__': validate()
