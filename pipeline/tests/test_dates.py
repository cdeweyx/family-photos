from fp.clocks import right
from fp.dates import span


def test_slow_clock_in_winter_and_summer():
    assert right("NIKON D40", "2010-12-24T19:00:00")[0] == "2010-12-25T09:00:00"
    assert right("NIKON D40", "2010-07-03T19:00:00")[0] == "2010-07-04T10:00:00"


def test_other_cameras_are_left_alone():
    assert right("Canon PowerShot S330", "2006-01-02T03:04:05")[0] == "2006-01-02T03:04:05"


def test_partial_dates_cover_their_whole_span():
    a, b = span("1969-02")
    assert 27.9 < b - a < 28
    assert span("1969/1970")[1] - span("1969/1970")[0] > 728


def test_places_roll_up_to_the_name_people_use():
    from fp.lanes import town
    assert town("Some Museum, New York City") == "New York City"
    assert town("A Trailhead, Big Park, Virginia (likely)") == "Big Park, Virginia"
    assert town("Near Smalltown, Maryland (likely)") == "Smalltown, Maryland"


def test_tape_names_read_like_speech():
    from fp.video.rollup import spoken
    assert spoken("Sept/Oct/Dec1990.mp4") == "September, October and December 1990"
    assert spoken("1991Summer") == "summer 1991"
    assert spoken("Dec1992/Jan1993") == "December 1992 and January 1993"
    assert spoken("Mary's recital 1990") == "Mary's recital 1990"
