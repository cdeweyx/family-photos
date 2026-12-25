"""Sorting faces again: whoever has been named stays named, and nobody new is. Every face, name and picture here is made up."""
import contextlib, json, pathlib, tempfile

import numpy as np

from fp import faces
from fp.leads import choose

A, B, C = np.eye(512, dtype=np.float32)[:3]


def like(who, n, much=0.9):
    """A made-up face vector this close to who, and different from every other n."""
    v = much * who + np.sqrt(1 - much ** 2) * np.eye(512, dtype=np.float32)[10 + n]
    return v / np.linalg.norm(v)


def row(fid, **k):
    return {"id": fid, "item": fid.rsplit("-", 1)[0], "era": "now", "box": [0.4, 0.4, 0.1, 0.1], "score": 0.9, "px": 200, "strength": 22.0,
            "turn": 0.0, "kind": "person", **k}


def grouped(gid, ids):
    return {"id": gid, "era": "now", "size": len(ids), "soft": False, "items": len(ids), "cover": ids[0], "tight": 0.9, "loosest": 0.9, "art": False, "faces": ids}


@contextlib.contextmanager
def library():
    """Ann (g-ann) has three clear faces and, by hand, two the finder would never put with her. Bob (g-bob) has three."""
    was = {k: getattr(faces, k) for k in ("LIBRARY", "ANALYSIS", "OUT", "CROPS", "Finder", "read", "crop", "detail")}
    with tempfile.TemporaryDirectory() as d:
        root = pathlib.Path(d)
        faces.LIBRARY, faces.ANALYSIS, faces.OUT, faces.CROPS = root, root / "analysis", root / "analysis" / "faces", root / "crops"
        faces.detail = lambda fid: 0.01
        rows = [row(f"ann{n}-1") for n in range(3)] + [row(f"bob{n}-1") for n in range(3)]
        rows += [row("film1-1", px=20, strength=9.0), row("film2-1", px=20, strength=9.0, turn=-2.0)]
        v = [like(A, n) for n in range(3)] + [like(B, n + 3) for n in range(3)] + [like(C, 6), like(B, 7)]
        faces.save({"seen": {r["item"]: "now" for r in rows}, "faces": rows}, np.array(v))
        put({"groups": [grouped("g-ann", ["ann0-1", "ann1-1", "ann2-1"]), grouped("g-bob", ["bob0-1", "bob1-1", "bob2-1"]), grouped("g-film", ["film1-1", "film2-1"])]})
        edits = [{"type": "name", "group": "g-ann", "name": "Ann"}, {"type": "name", "group": "g-bob", "name": "Bob"},
                 {"type": "face", "face": "film1-1", "group": "g-ann"}, {"type": "face", "face": "film2-1", "group": "g-ann"}]
        (root / "edits.jsonl").write_text("".join(json.dumps(e) + "\n" for e in edits))
        try:
            yield root
        finally:
            for k, x in was.items():
                setattr(faces, k, x)


def put(clusters):
    faces.write_json(faces.OUT / "clusters.json", clusters)


def groups():
    return {g["id"]: g["faces"] for g in faces.read_json(faces.OUT / "clusters.json")["groups"]}


def add(*new):
    d, v = faces.load()
    d["faces"] += [r for r, _ in new]
    d["seen"] |= {r["item"]: "now" for r, _ in new}
    faces.save(d, np.concatenate([v, np.array([x for _, x in new])]))


def test_sorting_again_keeps_every_named_face_and_names_no_new_one():
    with library():
        before = groups()
        add(*[(row(f"new{n}-1"), like(A, 20 + n, 0.97)) for n in range(3)])
        faces.group()
        after = groups()
        assert {g: after.get(g) for g in before} == before
        fresh = [g for g, ids in after.items() if "new0-1" in ids]
        assert fresh and fresh[0] not in before
        # Still worth asking whether they're the same person.
        asks = faces.read_json(faces.OUT / "clusters.json")["maybe_same"]
        assert any({m["a"], m["b"]} == {"g-ann", fresh[0]} for m in asks)


def test_a_chosen_cover_is_still_theirs_after_sorting_again():
    with library():
        def cover():
            people = [{"id": g, "faces": ids} for g, ids in groups().items()]
            cat = choose({"items": [{"id": "film1"}], "moments": [], "people": people}, {"fronts": {"g-film": "film1"}})
            return [(p["front"], p["faces"]) for p in cat["people"] if "front" in p]
        before = cover()
        assert before == [("film1", ["film1-1", "film2-1"])]
        add(*[(row(f"new{n}-1", px=900, strength=26.0), like(C, 20 + n, 0.97)) for n in range(3)])
        faces.group()
        assert cover() == before


def test_looking_for_faces_again_keeps_the_ones_the_finder_misses():
    with library():
        before = groups()

        class Finder:
            """Sees one face in the middle of ann0, a little off from last time, and a stranger beside her. Misses everyone else."""
            def detect(self, rgb):
                at = {1: [(41, 41, 51, 51), (70, 40, 80, 50)]}.get(int(rgb[0, 0, 0]), [])
                return [(0.9, np.array(b, np.float32) * 10, np.zeros((5, 2), np.float32)) for b in at]

            def embed(self, rgb, points):
                return like(A, 30), 22.0

        faces.Finder, faces.crop = Finder, lambda *a: None
        faces.read = lambda path: np.full((1000, 1000, 3), 1 if path == "ann0" else 0, np.uint8)
        looked = ["ann0", "ann1", "film1", "film2"]
        faces.forget(looked)
        faces.find({i: i for i in looked}, "now")
        d, v = faces.load()
        assert len(d["faces"]) == len(v) == 9 and set(d["seen"]) >= set(looked)
        assert [f["id"] for f in d["faces"] if f["item"] == "ann0"] == ["ann0-1", "ann0-750450"]
        d["faces"][-1]["kind"] = "person"
        faces.save(d, v)
        faces.group()
        assert {g: groups().get(g) for g in before} == before and "ann0-750450" not in sum(groups().values(), [])


def test_an_id_that_was_named_never_goes_to_other_faces():
    with library() as root:
        add(*[(row(f"new{n}-1"), like(C, 20 + n, 0.97)) for n in range(3)])
        faces.group()
        fresh = next(g for g, ids in groups().items() if "new0-1" in ids)
        # Say that group was joined to Ann, and then its faces were all lost from the groups.
        with open(root / "edits.jsonl", "a") as f:
            f.write(json.dumps({"type": "merge", "group": fresh, "into": "g-ann"}) + "\n")
        put({"groups": [g for g in faces.read_json(faces.OUT / "clusters.json")["groups"] if g["id"] != fresh]})
        faces.group()
        again = next(g for g, ids in groups().items() if "new0-1" in ids)
        assert again != fresh


def test_sorting_stops_when_a_named_face_is_missing():
    with library():
        before = groups()
        d, v = faces.load()
        faces.save({**d, "faces": d["faces"][:-1]}, v[:-1])
        try:
            faces.group()
        except SystemExit:
            assert groups() == before
        else:
            raise AssertionError("it sorted without her")
