"""Regression checks for the acceptance gates, using mutated in-memory records."""
import copy
import unittest

import validate


class LibraryValidationTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.records, cls.sources = validate.load_library()

    def changed(self):
        return copy.deepcopy(self.records)

    def assert_rejected(self, records, message):
        errors = validate.validate_records(records, self.sources)
        self.assertTrue(any(message in error for error in errors), errors)

    def test_checked_in_library_passes(self):
        self.assertEqual([], validate.validate_records(self.records, self.sources))
        for name, content in validate.reports(self.records).items():
            self.assertEqual(content, (validate.ROOT / name).read_text(encoding="utf-8"))

    def test_country_quotas_cannot_hide_under_collection_quota(self):
        records = self.changed()
        next(r for r in records if r["country_code"] == "IT")["country_code"] = "FR"
        self.assert_rejected(records, "country_code quotas")

    def test_source_research_never_implies_human_approval(self):
        records = self.changed()
        records[0]["review"]["human_status"] = "approved"
        self.assert_rejected(records, "human_status")
        records = self.changed()
        records[0]["review"]["cooking_tested"] = True
        self.assert_rejected(records, "cooking_tested")

    def test_permission_required_publisher_is_not_executable_source(self):
        records = self.changed()
        records[0]["source"]["publisher_id"] = "budget-bytes"
        self.assert_rejected(records, "reference-only publisher")

    def test_source_quantities_cannot_be_silently_invented(self):
        records = self.changed()
        item = next(i for r in records for i in validate.ingredients(r) if i["source_quantity_text"] is None)
        item["quantity"] = {"kind": "exact", "minimum": 100, "maximum": 100}
        self.assert_rejected(records, "invented quantity")

    def test_reversed_range_is_rejected(self):
        records = self.changed()
        item = records[0]["ingredient_groups"][0]["ingredients"][0]
        item["quantity"] = {"kind": "range", "minimum": 10, "maximum": 2}
        self.assert_rejected(records, "reversed quantity range")

    def test_components_cannot_disappear_or_merge_other_publishers(self):
        records = self.changed()
        recipe = next(r for r in records if r["components"])
        recipe["components"] = []
        self.assert_rejected(records, "dangling component/output")
        records = self.changed()
        recipe = next(r for r in records if r["components"])
        recipe["components"][0]["source_url"] = "https://example.org/unrelated"
        self.assert_rejected(records, "different publisher")

    def test_pho_ga_cannot_gain_unsupported_vegetables(self):
        for vegetable in ("carrot", "spinach"):
            records = self.changed()
            pho = next(r for r in records if r["native_name"] == "Phở gà")
            pho["ingredient_groups"][0]["ingredients"][0]["identity"]["source_name"] = vegetable
            self.assert_rejected(records, "unsupported carrot/spinach")

    def test_unknown_times_cannot_turn_into_zero(self):
        records = self.changed()
        recipe = next(r for r in records if r["times"]["total"]["source_text"] is None)
        recipe["times"]["total"]["minutes"] = 0
        self.assert_rejected(records, "missing total time")

    def test_typo_fields_and_malformed_dates_fail_schema(self):
        records = self.changed()
        records[0]["source"]["accessed_on"] = "not-a-date"
        records[0]["inventedField"] = "oops"
        errors = validate.validate_records(records, self.sources)
        self.assertTrue(any("accessed_on" in e for e in errors))
        self.assertTrue(any("Additional properties" in e for e in errors))


if __name__ == "__main__":
    unittest.main()
