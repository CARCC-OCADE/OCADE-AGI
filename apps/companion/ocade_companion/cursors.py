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


def ease(t: float) -> float:
    """Ease-out cubic: fast start, soft landing, the way a hand moves a mouse."""
    t = min(max(t, 0.0), 1.0)
    return 1 - (1 - t) ** 3


def duration(start: tuple[float, float], end: tuple[float, float]) -> float:
    return min(max(math.dist(start, end) / SPEED, MIN_GLIDE), MAX_GLIDE)


OFFICE = {"open": "opening", "set": "filling", "format": "styling", "get": "checking", "macro": "running a macro",
          "pdf": "saving a PDF", "read": "reading", "append": "writing", "replace": "editing"}


def doing(name: str, args: dict) -> str:
    """What an agent is doing right now, in a few words for its cursor's label: "filling C4", "checking A1:A9"."""
    if name == "office":
        return f"{OFFICE.get(str(args.get('action')), 'in Office')} {args.get('cell', '')}".strip()
    if name == "browser":
        return {"open": "opening a page", "click": f"pressing {args.get('target', '')}", "fill": f"filling {args.get('target', '')}",
                "read": "reading the page", "look": "looking at the page"}.get(str(args.get("action")), "browsing")[:30]
    if name == "invoke":
        return f"pressing {args.get('name', '')}"[:30]
    if name == "render":
        return f"rendering in {args.get('app', '')}"
    if name in ("write_file", "read_file", "create_spreadsheet"):
        return f"{label('', name).split(' · ')[1]} {args.get('path', '')}"[:30]
    return ""


def label(role: str, action: str, detail: str = "") -> str:
    words = {"invoke": "pressing", "browser": "in the browser", "office": "in Office", "video_edit": "editing video",
             "create_spreadsheet": "making a sheet", "write_file": "writing", "read_file": "reading",
             "read_screen": "looking", "launch_app": "opening an app", "type_text": "typing", "click": "clicking"}
    return f"{role} · {detail or words.get(action, action.replace('_', ' '))}"[:40]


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
    detail: str = ""
    window: int = 0  # the app window this cursor belongs to; it is drawn only over that window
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


def step(glides: dict[str, Glide], marks: dict, now: float, wall: float) -> dict[str, Glide]:
    """Folds the agents' latest marks (swarm.json) into their glides. `wall` is time.time() for the marks'
    `at`; `now` is the monotonic clock the animation runs on. Returns only the live cursors."""
    # Only agents acting at a spot inside an app window have a cursor; work in files and hidden apps has none.
    live = {role: m for role, m in marks.items() if isinstance(m, dict) and wall - float(m.get("at", 0)) < LIVE
            and "x" in m and "y" in m and m.get("window")}
    for role, mark in sorted(live.items()):
        target = (float(mark["x"]), float(mark["y"]))
        glide = glides.get(role)
        if glide is None:  # a new cursor appears where it first acts, then ripples
            glide = glides[role] = Glide(role, str(mark.get("colour", "#2a4bd7")), target, target, now)
        glide.colour = str(mark.get("colour", glide.colour))
        glide.aim(target, float(mark.get("at", 0)), str(mark.get("action", "")), now)
        glide.detail = str(mark.get("detail", ""))[:30]
        glide.window = int(mark["window"])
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


def _inside(px: float, py: float, points: list[tuple[float, float]]) -> bool:
    inside = False
    for (x1, y1), (x2, y2) in zip(points, points[1:] + points[:1]):
        if (y1 > py) != (y2 > py) and px < x1 + (py - y1) * (x2 - x1) / (y2 - y1):
            inside = not inside
    return inside


def shape(scale: float, label_width: int, origin: tuple[int, int] = (2, 2), label_at: tuple[int, int] = (14, 18),
          label_height: int = 18) -> list[tuple[int, int, int, int]]:
    """The exact pixels a cursor covers, as rectangles (x, y, width, height): its arrow (with a 1 px outline) and
    its label. Where windows cannot be see-through (X11), the cursor window is cut to this shape, so no box shows."""
    points = [(origin[0] + x * scale, origin[1] + y * scale) for x, y in ARROW]
    width = int(max(x for x, _ in points)) + 3
    height = int(max(y for _, y in points)) + 3
    mask = {(x, y) for y in range(height) for x in range(width) if _inside(x + 0.5, y + 0.5, points)}
    mask |= {(x + dx, y + dy) for x, y in mask for dx in (-1, 0, 1) for dy in (-1, 0, 1)}  # room for the outline
    rects = []
    for y in sorted({y for _, y in mask}):
        xs = sorted(x for x, yy in mask if yy == y)
        start = prev = xs[0]
        for x in xs[1:] + [None]:
            if x is not None and x == prev + 1:
                prev = x
                continue
            rects.append((start, y, prev - start + 1, 1))
            if x is not None:
                start = prev = x
    rects.append((label_at[0], label_at[1], label_width, label_height))
    return rects
