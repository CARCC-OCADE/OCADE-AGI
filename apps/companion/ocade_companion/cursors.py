"""The motion of the Swarm's coloured cursors, kept free of any window code so it can be tested.

Each agent has one Glide. When the agent acts on a control somewhere else, its cursor eases from where it
is to the control's centre (ease-out cubic, faster for short hops), then a ring ripples out in the agent's
colour as the action lands. Agents working inside hidden apps glide to a slot in a strip beside the bubble.
The person's own pointer is never moved: these cursors are drawn on a click-through overlay."""

from __future__ import annotations

import math
from dataclasses import dataclass

SPEED = 1800.0  # pixels per second at the start of a glide
MIN_GLIDE, MAX_GLIDE = 0.18, 0.6  # seconds
RIPPLE = 0.45  # seconds a click ring lasts
RIPPLE_RADIUS = 22
LIVE = 2.5  # seconds a cursor stays after its agent's last action
# The arrow, tip at (0, 0), in the shape people know as a pointer.
ARROW = ((0, 0), (0, 18), (4.6, 13.8), (7.8, 21), (10.6, 19.8), (7.4, 12.8), (13, 12.8))
STRIP_GAP = 30  # pixels between cursors in the strip beside the bubble


def ease(t: float) -> float:
    """Ease-out cubic: fast start, soft landing, the way a hand moves a mouse."""
    t = min(max(t, 0.0), 1.0)
    return 1 - (1 - t) ** 3


def duration(start: tuple[float, float], end: tuple[float, float]) -> float:
    return min(max(math.dist(start, end) / SPEED, MIN_GLIDE), MAX_GLIDE)


def label(role: str, action: str) -> str:
    words = {"invoke": "pressing", "browser": "in the browser", "office": "in Office", "video_edit": "editing video",
             "create_spreadsheet": "making a sheet", "write_file": "writing", "read_file": "reading",
             "read_screen": "looking", "launch_app": "opening an app", "type_text": "typing", "click": "clicking"}
    return f"{role} · {words.get(action, action.replace('_', ' '))}"[:40]


@dataclass
class Glide:
    role: str
    colour: str
    start: tuple[float, float]
    end: tuple[float, float]
    began: float
    length: float = 0.0
    ripple_at: float | None = None
    action: str = ""
    seen: float = 0.0  # the `at` of the last mark this glide took in

    def position(self, now: float) -> tuple[float, float]:
        if self.length <= 0:
            return self.end
        k = ease((now - self.began) / self.length)
        return (self.start[0] + (self.end[0] - self.start[0]) * k, self.start[1] + (self.end[1] - self.start[1]) * k)

    def ripple(self, now: float) -> tuple[float, float] | None:
        """(radius, strength 1..0) of the click ring, or None when no ring is showing."""
        if self.ripple_at is None or not 0 <= now - self.ripple_at < RIPPLE:
            return None
        k = (now - self.ripple_at) / RIPPLE
        return 4 + (RIPPLE_RADIUS - 4) * ease(k), 1 - k

    def aim(self, target: tuple[float, float], at: float, action: str, now: float) -> None:
        """Takes in a new mark: glide to `target`, and ripple when this is a new action."""
        if target != self.end:
            here = self.position(now)
            self.start, self.end, self.began = here, target, now
            self.length = duration(here, target)
        if at != self.seen:
            self.seen, self.action = at, action
            self.ripple_at = max(now, self.began + self.length)


def strip_slot(home: tuple[float, float], index: int) -> tuple[float, float]:
    """Where an agent with no on-screen target waits: a column to the left of the bubble."""
    return home[0] - 150, home[1] + 10 + index * STRIP_GAP


def step(glides: dict[str, Glide], marks: dict, home: tuple[float, float], now: float, wall: float) -> dict[str, Glide]:
    """Folds the agents' latest marks (swarm.json) into their glides. `wall` is time.time() for the marks'
    `at`; `now` is the monotonic clock the animation runs on. Returns only the live cursors."""
    live = {role: m for role, m in marks.items() if isinstance(m, dict) and wall - float(m.get("at", 0)) < LIVE}
    slot = 0
    for role, mark in sorted(live.items()):
        if "x" in mark and "y" in mark:
            target = (float(mark["x"]), float(mark["y"]))
        else:
            target = strip_slot(home, slot)
            slot += 1
        glide = glides.get(role)
        if glide is None:  # a new cursor appears where it first acts, then ripples
            glide = glides[role] = Glide(role, str(mark.get("colour", "#2a4bd7")), target, target, now)
        glide.colour = str(mark.get("colour", glide.colour))
        glide.aim(target, float(mark.get("at", 0)), str(mark.get("action", "")), now)
    return {role: glide for role, glide in glides.items() if role in live}


def arrow(x: float, y: float, scale: float = 1.1) -> list[float]:
    """The arrow's polygon points with its tip at (x, y), flat for Tk's create_polygon."""
    return [v for px, py in ARROW for v in (x + px * scale, y + py * scale)]


def ink(colour: str) -> str:
    """Label text that stays readable on the agent's colour: dark on bright colours, white on the rest."""
    try:
        r, g, b = (int(colour.lstrip("#")[i:i + 2], 16) for i in (0, 2, 4))
    except ValueError:
        return "white"
    return "#111827" if 0.299 * r + 0.587 * g + 0.114 * b > 160 else "white"
