"""Pictures chosen by eye: what counts, and what's quietly dropped."""
from fp.leads import choose


def made():
    return {"items": [{"id": i} for i in ("a", "b", "c")], "moments": [],
            "people": [{"id": "g1", "front": "c"}], "places": [{"key": "k", "label": "Lake", "items": ["a"]}], "traditions": []}


def test_a_chosen_front_goes_on_its_book():
    cat = choose(made(), {"fronts": {"Lake": "a", "g1": "b"}})
    assert cat["places"][0]["front"] == "a" and cat["people"][0]["front"] == "b"


def test_a_front_that_is_gone_is_dropped():
    cat = choose(made(), {"fronts": {"g1": "nope"}, "weak": ["b"]})
    assert "front" not in cat["people"][0] and cat["items"][1]["star"] == -1


def test_a_picture_that_isnt_about_it_leaves_the_book_and_a_title_says_what_leads():
    cat = made()
    cat["moments"] = [{"id": "m1", "from": 0, "to": 2, "hero": "a", "title": "Robot and kite"}, {"id": "m2", "from": 2, "to": 3, "hero": "c"}]
    cat["places"][0]["items"] = ["a", "b"]
    cat = choose(cat, {"drops": {"Lake": ["b"]}, "titles": {"m1": "Kite", "b": "Robot upside down"}})
    assert cat["places"][0]["items"] == ["a"] and cat["moments"][0]["title"] == "Kite" and not cat["moments"][1].get("title")
    assert cat["items"][1]["name"] == "Robot upside down" and cat["items"][1]["ns"] 


def test_a_book_with_every_picture_taken_out_is_gone():
    cat = choose(made(), {"drops": {"Lake": ["a"]}, "fronts": {"Lake": "a"}})
    assert cat["places"] == [] and len(cat["items"]) == 3


def test_a_film_can_end_sooner_but_never_later_or_before_its_still():
    end = lambda s: choose({**made(), "items": [{"id": "v", "a": 10, "b": 60, "pt": 30}]}, {"ends": {"v": s, "gone": 5}})["items"][0]["b"]
    assert [end(s) for s in (59.5, 61, 20, 5)] == [59.5, 60, 60, 60]
