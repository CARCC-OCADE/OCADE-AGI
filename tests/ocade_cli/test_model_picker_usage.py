"""Usage bar and percentage text shared by the model pickers and ``/usage``."""

from ocade_cli.model_picker_usage import format_percent_used, render_bar


def test_render_bar_fills_with_the_fraction_given():
    assert render_bar(1.0) == "[||||||||||]"
    assert render_bar(0.0) == "[          ]"
    assert "|" in render_bar(0.01) and render_bar(0.01) != "[||||||||||]"
    assert render_bar(0.999) != "[||||||||||]"


def test_percent_used_never_rounds_to_none_or_all():
    assert format_percent_used(0.0) == "0%"
    assert format_percent_used(0.0001) == "<1%"
    assert format_percent_used(0.0047) == "<1%"
    assert format_percent_used(0.01) == "1%"
    assert format_percent_used(0.996) == "99%"
    assert format_percent_used(0.9999) == "99%"
    assert format_percent_used(1.0) == "100%"
