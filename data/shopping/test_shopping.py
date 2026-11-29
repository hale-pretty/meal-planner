import unittest
import copy
from validate import validate
from build import quantity

class ShoppingReviewTests(unittest.TestCase):
    def test_review_covers_all_sources_and_requires_every_active_purchase(self):
        catalog, decisions = validate()
        self.assertEqual(len(decisions), 90)
        self.assertEqual(len({d['code'] for d in decisions}), 90)
        self.assertTrue(all(d['reasons'] for d in decisions if d['status']=='archived'))
        self.assertEqual({p['retailerCode'] for p in catalog['products']}, {'tesco','dunnes','asia-market'})
    def test_mass_conversions_and_unknown_source_measures(self):
        item={'quantity':{'kind':'exact','minimum':1},'unit':'lb'}
        self.assertEqual(quantity(item,'chicken-breast-raw',False),(453.592,'G'))
        item['unit']='cups'; self.assertEqual(quantity(item,'wheat-flour-plain',False),(None,None))
        item['unit']='g';item['quantity']['kind']='range'; self.assertEqual(quantity(item,'salt',False),(None,None))
        item['quantity']['kind']='exact'; self.assertEqual(quantity(item,'salt',True),(None,None))
    def test_optional_ingredients_and_prepared_outputs_are_accounted_for(self):
        _, decisions=validate()
        pho=next(d for d in decisions if d['code']=='vn-chicken-pho')
        self.assertEqual(pho['status'],'active')
        self.assertTrue(any('Optional extra' in e['reason'] for e in pho['excluded']))
        self.assertEqual(pho['shopping']['servings'],6)
        self.assertTrue(any(i['quantity'] is None for i in pho['shopping']['ingredients']))
if __name__=='__main__':unittest.main()
