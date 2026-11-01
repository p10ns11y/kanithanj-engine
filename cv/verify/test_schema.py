#!/usr/bin/env python3
"""Schema: real local CV data carries a provenance line; the schema must accept it."""
from __future__ import annotations

import json
import tempfile
import unittest
from pathlib import Path

from verify import validate_schema

ROOT = Path(__file__).resolve().parents[1]
SCHEMA = ROOT / "schema" / "cv.schema.json"
FIXTURE = ROOT / "fixtures" / "cv.synthetic.json"


def _check(extra: dict) -> None:
    data = {**json.loads(FIXTURE.read_text()), **extra}
    with tempfile.NamedTemporaryFile("w", suffix=".json", delete=False) as f:
        json.dump(data, f)
    validate_schema(SCHEMA, Path(f.name))


class SchemaTests(unittest.TestCase):
    def test_accepts_source_provenance(self) -> None:
        _check({"source": "migrated from an older cv.typ"})

    def test_rejects_non_string_source(self) -> None:
        with self.assertRaises(SystemExit):
            _check({"source": 1})

    def test_accepts_year_only_education(self) -> None:
        ed = json.loads(FIXTURE.read_text())["education"][0]
        _check({"education": [{**ed, "from": "2010", "to": "2016"}]})

    def test_rejects_year_only_experience(self) -> None:
        ex = json.loads(FIXTURE.read_text())["experience"][0]
        with self.assertRaises(SystemExit):
            _check({"experience": [{**ex, "from": "2010"}]})

    def test_accepts_ongoing_independent_work(self) -> None:
        ind = json.loads(FIXTURE.read_text())["independent"]
        _check({"independent": {**ind, "to": None}})

    def test_still_rejects_unknown_keys(self) -> None:
        with self.assertRaises(SystemExit):
            _check({"nope": 1})


if __name__ == "__main__":
    unittest.main()
