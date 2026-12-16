"""Pop-ups that get in an agent's way, and which button (if any) clears them.

Apps and sites throw up windows the task never asked for: update offers, tips, sign-in nags, cookie banners,
surveys, "rate us". The agent should clear those and carry on. Others carry a real decision (save or discard,
delete, allow admin rights, pay) and must never be clicked away blindly: those go back to the planner.

The rule is one function, `choose`, used by both the desktop (screen.py) and the browser (browser.py):
- a pop-up is a nuisance when its title or text matches NUISANCE and none of its buttons is DANGER;
- the button pressed is the first match in SAFE order (the most declining choice that still closes it);
- anything else is reported, so the planner decides with invoke or the browser tool."""

from __future__ import annotations

import re
from dataclasses import dataclass, field

NUISANCE = re.compile(
    r"update|upgrade|what'?s new|tip|welcome|get started|tour|sign ?in|log ?in|create an account|subscribe|newsletter"
    r"|cookie|consent|privacy|gdpr|notification|survey|feedback|rate (us|this)|review|trial|activate|premium|offer"
    r"|default (app|browser)|set as default|pin to|install (the )?app|try the new|restore pages|didn'?t shut down|crash recovery",
    re.IGNORECASE)
# Buttons that decide something real: never pressed to clear a pop-up.
DANGER = re.compile(r"delete|remove|erase|format|overwrite|replace|discard|don'?t save|pay|buy|purchase|order|send|"
                    r"submit|allow|grant|yes|install now|restart now|uninstall|reset|sign out|log ?out", re.IGNORECASE)
# The most declining choice first: what a careful person clicks to get rid of a nag.
SAFE = ("reject all", "reject", "necessary only", "only necessary", "essential only", "decline", "no thanks", "no, thanks",
        "not now", "maybe later", "remind me later", "later", "skip", "skip for now", "dismiss", "close", "got it",
        "continue without", "x", "×", "ok")


@dataclass(frozen=True)
class Popup:
    title: str
    text: str = ""
    buttons: tuple[str, ...] = field(default_factory=tuple)

    def describe(self) -> str:
        text = f" says {self.text[:160]!r}" if self.text else ""
        return f"pop-up {self.title[:80]!r}{text}; buttons: {', '.join(self.buttons[:8]) or 'none'}"


def _label(name: str) -> str:
    return re.sub(r"\s+", " ", name.replace("&", "")).strip().lower()


def choose(popup: Popup) -> str | None:
    """The button that clears this pop-up, or None when it must go to the planner."""
    words = f"{popup.title} {popup.text}"
    if not NUISANCE.search(words):
        return None
    labels = {_label(b): b for b in popup.buttons if b.strip()}
    for safe in SAFE:
        if safe in labels and not DANGER.search(safe):
            if safe == "ok" and len(labels) > 1:  # OK next to other choices may be the accepting one
                continue
            return labels[safe]
    for label, button in labels.items():  # "Not now, thanks", "Close dialog", "Skip this step"
        if not DANGER.search(label) and any(label.startswith(s) for s in SAFE if len(s) > 2):
            return button
    return None


def note(popup: Popup, pressed: str | None) -> str:
    """The line appended to an action's result, so the planner knows what happened."""
    if pressed:
        return f" [cleared {popup.describe()} by pressing {pressed!r}]"
    return f" [{popup.describe()} is open: decide with invoke (its window and button names) before going on]"
