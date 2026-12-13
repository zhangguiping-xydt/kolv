import json
import unittest
from exploration import measure


class Counts(unittest.TestCase):
    def test_codex(self):
        def item(command):
            return json.dumps(
                {
                    "type": "item.completed",
                    "item": {"type": "command_execution", "command": command},
                }
            )

        read = item("""/bin/bash -lc "sed -n '2,4p' src/lib.py" """)
        command = item("rg -n 'a|b' src/")
        compound = item("cat src/lib.py && cat src/lib.py")
        data = "\n".join([read, read, command, compound, read, item("head src/lib.py")])
        self.assertEqual(
            measure("codex", data),
            dict(
                read=4, search=1, other=1, edit=0, duplicates=1, fileReads=4, revisits=2
            ),
        )

    def test_stream(self):
        def tool(name, offset):
            return dict(
                type="tool_use",
                name=name,
                input=dict(file_path="lib.py", offset=offset),
            )

        seq = [
            tool("Read", 2),
            tool("Read", 4),
            tool("Grep", 3),
            tool("Edit", 0),
            tool("Read", 2),
        ]
        data = json.dumps(dict(type="assistant", message=dict(content=seq)))
        self.assertEqual(
            measure("claude", data),
            dict(
                read=3, search=1, other=0, edit=1, duplicates=0, fileReads=3, revisits=1
            ),
        )

    def test_no_measurement(self):
        for client in ("codex", "claude"):
            for data in ("", "{}", '{"type":"assistant","message":{}'):
                self.assertIsNone(measure(client, data))


if __name__ == "__main__":
    unittest.main()
