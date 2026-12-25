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
    cat["moments"] = [{"id": "m1", "from": 0, "to": 2, "hero": "a", "title": "Tiger and rhino"}, {"id": "m2", "from": 2, "to": 3, "hero": "c"}]
    cat["places"][0]["items"] = ["a", "b"]
    cat = choose(cat, {"drops": {"Lake": ["b"]}, "titles": {"m1": "Rhino", "b": "Tiger asleep"}})
    assert cat["places"][0]["items"] == ["a"] and cat["moments"][0]["title"] == "Rhino" and not cat["moments"][1].get("title")
    assert cat["items"][1]["name"] == "Tiger asleep" and cat["items"][1]["ns"] 
