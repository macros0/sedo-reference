import json
import tempfile
import unittest
from pathlib import Path

from message_flows import build_flows


class MessageFlowTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.objects = Path(self.temp.name)
        self.rules = {"scenarios": [{"id": "request", "branches": [{"steps": [
            {"message": "10110", "direction": "to_sfr"}
        ]}]}]}
        self.row = dict(number="10110", environment="prod", title="Ответ", revision_id="one")
        self.catalog = {"revisions": [self.row], "registry": [
            dict(number="101", title="Прежний ответ", environment="prod"),
            dict(number="10110", title="Ответ", environment="test"),
        ], "message_transitions": {"pairs": [
            dict(previous="101", current="10110", source="notice", scope="Пособия")
        ]}}
        self.fields = {"one": [dict(name="responseOn", path="result/responseOn", doc="UUID запроса 10010")]}
        initial = self.build()
        self.rules["reviewed"] = {env: result["snapshots"] for env, result in initial.items()}

    def build(self):
        return build_flows(self.catalog, self.rules, self.fields, self.objects)["contours"]

    def test_new_message_and_retired_source_in_one_contour(self):
        self.catalog["registry"].append(dict(number="12610", title="Новое", environment="test"))
        self.row["listed_now"] = False
        result = self.build()
        self.assertEqual(result["test"]["unassigned"], ["12610"])
        self.assertEqual(result["test"]["covered"], ["10110"])
        self.assertEqual(result["prod"]["missing"], ["10110"])
        self.assertEqual(result["prod"]["unassigned"], ["101"])

    def test_only_confirmed_transitions_are_serialized(self):
        result = self.build()
        self.assertEqual(result["prod"]["previous"], {"10110": ["101"]})
        self.assertEqual(result["test"]["previous"], {})
        self.assertEqual(result["test"]["covered"], ["10110"])

    def test_revision_and_relationship_changes(self):
        self.fields["two"] = self.fields["one"] + [dict(name="extra", path="result/extra")]
        self.row.update(revision_id="two", document_version="4.0")
        self.assertEqual(self.build()["prod"]["changes"], {})
        self.fields["two"].append(dict(name="messageUuid10910", path="result/messageUuid10910"))
        self.assertIn("10110", self.build()["prod"]["changes"])
        self.assertEqual(self.build()["test"]["changes"], {})
        self.catalog["message_transitions"]["pairs"].clear()
        self.assertEqual(self.build()["prod"]["unassigned"], ["101"])
        self.assertIn("Изменилось соответствие типов", self.build()["prod"]["changes"]["10110"])

    def test_catalog_coverage(self):
        data = Path(__file__).resolve().parents[1] / "data"
        rules = json.loads((data / "message-flows.json").read_bytes())
        pairs = json.loads((data / "message-transitions.json").read_bytes())["pairs"]
        steps = {step["message"] for scenario in rules["scenarios"]
                 for branch in scenario["branches"] for step in branch["steps"]}
        for env in ("prod", "test"):
            covered = steps | {p["previous"] for p in pairs if p["current"] in steps}
            self.assertTrue(set(rules["reviewed"][env]) <= covered)
