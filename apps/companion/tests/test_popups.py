"""Pop-ups never block an agent: nuisances are cleared by their most declining button, real decisions are not."""

from __future__ import annotations

from contextlib import contextmanager

import pytest

from ocade_companion import popups, screen, tools
from ocade_companion.popups import Popup, choose


@pytest.mark.parametrize(("popup", "pressed"), [
    (Popup("Update available", "A new version is ready", ("Install now", "Remind me later")), "Remind me later"),
    (Popup("We value your privacy", "We use cookies", ("Accept all", "Reject all", "Customise")), "Reject all"),
    (Popup("Welcome to the app", "Take a quick tour?", ("Start tour", "Skip")), "Skip"),
    (Popup("Sign in to sync", "", ("Sign in", "Not now")), "Not now"),
    (Popup("What's new", "Version 5 brings dark mode", ("OK",)), "OK"),
    (Popup("Rate us", "Enjoying it?", ("Yes!", "No thanks")), "No thanks"),
    (Popup("Get notifications", "", ("Allow", "Close dialog")), "Close dialog"),
])
def test_nuisances_are_cleared_by_the_declining_button(popup, pressed):
    assert choose(popup) == pressed


@pytest.mark.parametrize("popup", [
    Popup("Notepad", "Do you want to save changes to notes.txt?", ("Save", "Don't Save", "Cancel")),
    Popup("Delete file", "Are you sure you want to delete report.docx?", ("Yes", "No")),
    Popup("User Account Control", "Do you want to allow this app to make changes?", ("Yes", "No")),
    Popup("Update", "Restart to finish installing", ("Restart now",)),  # only a risky choice: ask
    Popup("Confirm purchase", "Pay $9.99?", ("Pay", "Cancel")),
])
def test_real_decisions_go_back_to_the_planner(popup):
    assert choose(popup) is None


def test_notes_say_what_happened():
    nag = Popup("Update available", "", ("Later",))
    assert "cleared pop-up 'Update available'" in popups.note(nag, "Later")
    assert "decide with invoke" in popups.note(Popup("Save?", "", ("Save",)), None)


class _Control:
    def __init__(self, kind, name="", cls="", modal=False, children=()):
        self.ControlTypeName, self.Name, self.ClassName = kind, name, cls
        self.modal, self.children, self.pressed = modal, list(children), []

    def GetChildren(self):
        return [c for c in self.children if c.ControlTypeName == "WindowControl"]

    def GetWindowPattern(self):
        return self

    @property
    def IsModal(self):
        return self.modal


def test_desktop_dialogs_are_found_and_cleared_without_the_mouse(monkeypatch):
    later = _Control("ButtonControl", "Later")
    nag = _Control("WindowControl", "Update available", cls="#32770",
                   children=[_Control("TextControl", "Version 9 is ready"), _Control("ButtonControl", "Install now"), later])
    shown = [_Control("WindowControl", "Editor", children=[nag]), _Control("WindowControl", "Editor")]
    acted = []

    @contextmanager
    def fake_uia():
        class Auto:
            @staticmethod
            def GetForegroundControl():
                return shown[0] if not acted else shown[1]
        yield Auto

    monkeypatch.setattr(screen, "available", lambda: True)
    monkeypatch.setattr(screen, "_uia", fake_uia)
    monkeypatch.setattr(screen, "_walk", lambda control: [(c, 1) for c in control.children])
    monkeypatch.setattr(screen, "_act", lambda control, action, value: acted.append((control.Name, action)) or "")
    out = screen.clear_popups()
    assert acted == [("Later", "click")]
    assert "cleared pop-up 'Update available' says 'Version 9 is ready'" in out and "'Later'" in out


def test_a_decision_dialog_is_described_not_pressed(monkeypatch):
    save = _Control("WindowControl", "Notepad", cls="#32770",
                    children=[_Control("TextControl", "Save changes?"), _Control("ButtonControl", "Save"),
                              _Control("ButtonControl", "Don't Save")])

    @contextmanager
    def fake_uia():
        class Auto:
            @staticmethod
            def GetForegroundControl():
                return save
        yield Auto

    monkeypatch.setattr(screen, "available", lambda: True)
    monkeypatch.setattr(screen, "_uia", fake_uia)
    monkeypatch.setattr(screen, "_walk", lambda control: [(c, 1) for c in control.children])
    monkeypatch.setattr(screen, "_act", lambda *a: pytest.fail("a decision must not be pressed"))
    monkeypatch.setitem(tools.ACTIONS, "invoke", lambda **a: "click Button 'Close'")
    ok, out = tools.run("invoke", {"name": "Close"})
    assert ok and out.startswith("click Button 'Close' [pop-up 'Notepad'") and "Don't Save" in out
