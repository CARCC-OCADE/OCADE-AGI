"""The Swarm's coloured cursors glide smoothly to where each agent acts and ripple when it acts."""

from __future__ import annotations

import pytest

from ocade_companion import cursors


def test_ease_starts_fast_and_lands_softly():
    assert cursors.ease(0) == 0 and cursors.ease(1) == 1 and cursors.ease(2) == 1
    first, last = cursors.ease(0.1) - cursors.ease(0), cursors.ease(1) - cursors.ease(0.9)
    assert first > 10 * last


def test_glide_length_scales_with_distance_within_bounds():
    assert cursors.duration((0, 0), (5, 0)) == cursors.MIN_GLIDE
    assert cursors.duration((0, 0), (5000, 0)) == cursors.MAX_GLIDE
    assert cursors.MIN_GLIDE < cursors.duration((0, 0), (600, 0)) < cursors.MAX_GLIDE


def test_cursor_glides_to_the_new_target_then_ripples():
    glides = cursors.step({}, {"Worker 1": {"colour": "#10b981", "action": "invoke", "at": 100, "x": 0, "y": 0, "window": 7}},
                          now=10, wall=101)
    glide = glides["Worker 1"]
    assert glide.position(10) == (0, 0)
    assert glide.ripple(10.1) is not None  # its first action ripples where it appears
    cursors.step(glides, {"Worker 1": {"colour": "#10b981", "action": "invoke", "at": 102, "x": 600, "y": 0, "window": 7}},
                 now=11, wall=102)
    middle = glide.position(11 + glide.length / 2)
    assert 0 < middle[0] < 600 and middle[1] == 0
    assert middle[0] > 300  # ease-out: past halfway at half time
    assert glide.position(11 + glide.length) == pytest.approx((600, 0))
    assert glide.ripple(11 + glide.length / 2) is None  # the ring waits until the cursor lands
    radius, strength = glide.ripple(11 + glide.length + 0.05)
    assert 4 < radius < cursors.RIPPLE_RADIUS and 0 < strength < 1


def test_a_glide_redirected_mid_flight_starts_from_where_it_is():
    glides = cursors.step({}, {"A": {"at": 1, "x": 0, "y": 0, "window": 7}}, now=0, wall=1)
    cursors.step(glides, {"A": {"at": 2, "x": 1000, "y": 0, "window": 7}}, now=1, wall=2)
    here = glides["A"].position(1.1)
    cursors.step(glides, {"A": {"at": 3, "x": 0, "y": 500, "window": 7}}, now=1.1, wall=3)
    assert glides["A"].position(1.1) == pytest.approx(here)  # no jump


def test_only_agents_inside_an_app_window_get_a_cursor():
    """Work in files or hidden apps draws nothing; a stale mark vanishes; the cursor knows its app's window."""
    marks = {"Worker 2": {"at": 50, "action": "office"}, "Worker 3": {"at": 50, "x": 5, "y": 5},
             "Worker 4": {"at": 50, "x": 9, "y": 9, "window": 0x600014}, "Worker 9": {"at": 1, "x": 5, "y": 5, "window": 3}}
    glides = cursors.step({}, marks, now=0, wall=51)
    assert set(glides) == {"Worker 4"} and glides["Worker 4"].window == 0x600014


def test_labels_and_drawing_helpers():
    assert cursors.label("Worker 3", "invoke") == "Worker 3 · pressing"
    assert cursors.label("Worker 2", "office", cursors.doing("office", {"action": "set", "cell": "B4"})) == "Worker 2 · filling B4"
    assert cursors.doing("office", {"action": "get", "cell": "A1:A9"}) == "checking A1:A9"
    assert cursors.label("Monitor", "custom_step") == "Monitor · custom step"
    points = cursors.arrow(100, 50)
    assert points[:2] == [100, 50] and len(points) == 2 * len(cursors.ARROW)
    assert cursors.ink("#eab308") == "#111827" and cursors.ink("#2a4bd7") == "white"
