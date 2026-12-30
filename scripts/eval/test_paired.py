"""Offline harness regressions. No model or API key required."""
import json
import unittest
from pathlib import Path

from paired import STATES, attempt, passes, prepare, prompt, summarize, trials


class TrialTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tasks = prepare()["tasks"]

    def test_only_matching_lessons_reach_the_agent(self):
        for t in self.tasks:
            plain = prompt(t, [])
            for flag, state in t["states"].items():
                actual = prompt(t, state["lessons"])
                self.assertNotIn(t["rule"], actual)
                self.assertEqual(t["lesson"] in actual, flag == "applicable")
                self.assertEqual(plain == actual, flag != "applicable")

    def test_grader_has_no_host_and_interrupts_loops(self):
        t = self.tasks[0]
        for body in ["process.exit(1)", "require('fs')", "while (true) {}"]:
            self.assertFalse(passes(t, body, t["prior"]))

    def test_reader_then_real_edit_and_counter_accounting(self):
        t = next(t for t in self.tasks if t["id"] == "title")
        actions = iter(["READ stripFencedCodeBlocks", "const cleaned = stripFencedCodeBlocks(body);"])
        result = attempt(t, t["states"]["applicable"], lambda _: (next(actions), 12, 4))
        self.assertTrue(result["solved"])
        self.assertEqual((result["input"], result["output"], result["turns"]), (24, 8, 2))

    def test_recorded_pairs_are_complete_and_reproduce_the_published_counts(self):
        records = Path(__file__).with_name("paired-results.jsonl").read_text().splitlines()
        rows = [json.loads(record) for record in records]
        self.assertEqual(len(rows), 2 * len(self.tasks) * len(STATES))
        for protocol, solved in [("pilot", 0), ("localized", 2)]:
            pairs = [row for row in rows if row["protocol"] == protocol]
            self.assertEqual({r["id"] for r in pairs}, {t["id"] for t in self.tasks})
            for state, stats in summarize(pairs).items():
                self.assertEqual(stats["returned"], len(self.tasks) if state == "applicable" else 0)
                self.assertEqual((stats["gains"], stats["losses"]), (0, 0))
                self.assertEqual(stats["control"]["passed"], solved)
                self.assertEqual(stats["kolv"]["passed"], solved)
                if protocol == "pilot":
                    for arm in ("control", "kolv"):
                        self.assertIsNone(stats[arm]["perSuccess"])
                elif state == "applicable":
                    self.assertEqual(stats["control"]["perSuccess"],
                                     dict(input=2354, output=40, elapsedMs=3089.5))
                    self.assertEqual(stats["kolv"]["perSuccess"],
                                     dict(input=2471.5, output=40, elapsedMs=3192.5))

    def test_per_success_includes_the_cost_of_failed_attempts(self):
        rows = trials(self.tasks, lambda _: ("INVALID", 8, 1))
        rows[0]["control"]["solved"] = True
        result = summarize(rows)["applicable"]
        self.assertEqual(result["control"]["perSuccess"]["input"], len(self.tasks) * 16)
        self.assertEqual(result["control"]["perSuccess"]["output"], len(self.tasks) * 2)
        self.assertIsNone(result["kolv"]["perSuccess"])

    def test_pilot_accepts_numbered_edit_without_revealing_the_target(self):
        t = next(t for t in self.tasks if t["id"] == "title")
        self.assertNotIn("// replace this line", prompt(t, [], pilot=True))
        edit = "EDIT 2 const cleaned = stripFencedCodeBlocks(body);"
        result = attempt(t, t["states"]["applicable"], lambda _: (edit, 4, 2), pilot=True)
        self.assertTrue(result["solved"])

    def test_invalid_attempts_are_retained_and_incomplete_pairs_rejected(self):
        rows = trials(self.tasks, lambda _: ("INVALID", 8, 1))
        self.assertEqual(len(rows), len(self.tasks) * len(STATES))
        self.assertTrue(all(not row[arm]["solved"] for row in rows for arm in ("control", "kolv")))
        for state in STATES:
            order = [row["first"] for row in rows if row["state"] == state]
            self.assertEqual(order.count("control"), order.count("kolv"))
        rows[0]["kolv"]["solved"] = True
        rows[3]["control"]["solved"] = True
        result = summarize(rows)["applicable"]
        self.assertEqual((result["gains"], result["losses"]), (1, 1))
        with self.assertRaises(ValueError):
            summarize(rows[:-1])
        with self.assertRaises(ValueError):
            summarize([*rows[:-1], rows[0]])


if __name__ == "__main__":
    unittest.main()
