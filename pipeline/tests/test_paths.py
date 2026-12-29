"""Check path precedence without using the main checkout's settings."""
import json, os, tempfile
from pathlib import Path
from unittest.mock import patch


def test_source_folder():
    scratch = Path(__file__).resolve().parents[2] / ".context/tmp"
    scratch.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=scratch) as folder, patch.dict(os.environ, {"FAMILY_ORIGINALS": folder, "FAMILY_LIBRARY": folder}):
        from fp.paths import _originals
        checkout = Path(folder)
        del os.environ["FAMILY_ORIGINALS"]
        assert _originals(checkout) == Path.home() / "Pictures/Family Photos/Originals"
        file = checkout / ".env.owner.json"
        file.write_text("{}")
        assert _originals(checkout) == Path.home() / "Pictures/Family Photos/Originals"
        file.write_text(json.dumps({"originals": None}))
        try:
            _originals(checkout)
        except ValueError as error:
            assert "FAMILY_ORIGINALS" in str(error)
        else:
            raise AssertionError("A null originals folder must fail")
        file.write_text(json.dumps({"originals": "~/example"}))
        assert _originals(checkout) == Path.home() / "example"
        file.write_text("{")
        os.environ["FAMILY_ORIGINALS"] = folder
        assert _originals(checkout) == checkout
