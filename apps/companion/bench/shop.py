"""A small business web app for the speed test: contacts, orders, notes, stock, settings and a booking form, with menus
and pages like the ones people use every day. The server remembers what was really saved, so a task counts only when
its result is there."""

from __future__ import annotations

import html
import json
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlsplit

CITIES = ("Pune", "Delhi", "Chennai", "Kochi", "Jaipur")
STOCK = {"Tiles": 40, "Marble": 12, "Grout": 75, "Paint": 31, "Brushes": 8}
FORMS = {
    "contacts": (("Name", "text"), ("Phone", "text"), ("City", CITIES), ("Notes", "area")),
    "orders": (("Customer", "text"), ("Item", tuple(STOCK)), ("Quantity", "text"), ("Delivery date", "date")),
    "notes": (("Title", "text"), ("Text", "area")),
    "booking": (("Guest", "text"), ("Room", ("Single", "Double", "Suite")), ("Nights", "text"), ("Breakfast", "check")),
    "settings": (("Company name", "text"), ("Currency", ("INR", "USD", "EUR")), ("Weekly report", "check")),
}
STYLE = "body{font:15px system-ui;margin:0}nav{background:#123;padding:14px}nav a{color:#fff;margin-right:18px}main{padding:24px;max-width:760px}label{display:block;margin:12px 0 4px}input,select,textarea{font:inherit;padding:8px;width:320px}input[type=checkbox]{width:20px;height:20px}button{font:inherit;padding:10px 18px;margin:16px 8px 0 0}td,th{padding:8px 14px;border-bottom:1px solid #ddd;text-align:left}"


class Store:
    def __init__(self) -> None:
        self.reset()

    def reset(self) -> None:
        self.saved: dict[str, list[dict]] = {name: [] for name in FORMS}
        self.saved["contacts"] = [{"Name": n, "Phone": p, "City": c, "Notes": ""} for n, p, c in (("Asha Rao", "98200", "Pune"), ("Ravi Nair", "98311", "Kochi"), ("Meera Shah", "98422", "Jaipur"))]


def _field(name: str, kind) -> str:
    key = name.lower().replace(" ", "-")
    label = f'<label for="{key}">{name}</label>'
    if isinstance(kind, tuple):
        return label + f'<select id="{key}" name="{name}">' + "".join(f"<option>{o}</option>" for o in ("", *kind)) + "</select>"
    if kind == "area":
        return label + f'<textarea id="{key}" name="{name}" rows="3"></textarea>'
    return label + f'<input id="{key}" name="{name}" type="{"checkbox" if kind == "check" else kind}" autocomplete="off">'


def page(store: Store, path: str, query: dict) -> str:
    links = "".join(f'<a href="/{n}">{n.capitalize()}</a>' for n in (*FORMS, "stock"))
    name = path.strip("/")
    if name in FORMS:
        find = query.get("q", [""])[0].lower()
        rows = [r for r in store.saved[name] if find in json.dumps(r).lower()]
        table = "".join("<tr>" + "".join(f"<td>{html.escape(str(r.get(f, '')))}</td>" for f, _ in FORMS[name]) + "</tr>" for r in rows)
        body = (f"<h1>{name.capitalize()}</h1>" + ("<p role=status>Saved</p>" if "saved" in query else "")
                + f'<form role="search" action="/{name}"><label for="q">Search</label><input id="q" name="q" type="search"><button>Find</button></form>'
                + f'<form method="post" action="/{name}">' + "".join(_field(f, k) for f, k in FORMS[name]) + "<br><button>Save</button><button type=reset>Clear</button></form>"
                + f"<table><tr>{''.join(f'<th>{f}</th>' for f, _ in FORMS[name])}</tr>{table}</table>")
    elif name == "stock":
        body = "<h1>Stock</h1><table>" + "".join(f"<tr><td>{k}</td><td>{v}</td></tr>" for k, v in STOCK.items()) + "</table>"
    else:
        body = "<h1>Home</h1><p>Choose a page above.</p>"
    return f"<!doctype html><html lang=en><meta charset=utf-8><title>{name.capitalize() or 'Home'} - Shop</title><style>{STYLE}</style><nav>{links}</nav><main>{body}</main></html>"


def serve() -> tuple[str, Store, ThreadingHTTPServer]:
    store = Store()

    class Handler(BaseHTTPRequestHandler):
        def _send(self, status: int, body: str = "", **headers) -> None:
            data = body.encode()
            self.send_response(status)
            for key, value in {"Content-Type": "text/html; charset=utf-8", "Content-Length": str(len(data)), **headers}.items():
                self.send_header(key, value)
            self.end_headers()
            self.wfile.write(data)

        def do_GET(self) -> None:
            url = urlsplit(self.path)
            self._send(200, page(store, url.path, parse_qs(url.query, keep_blank_values=True)))

        def do_POST(self) -> None:
            name = self.path.strip("/")
            form = parse_qs(self.rfile.read(int(self.headers["Content-Length"])).decode(), keep_blank_values=True)
            store.saved[name].append({k: v[0] for k, v in form.items()})
            self._send(303, Location=f"/{name}?saved")

        def log_message(self, *_args) -> None: ...

    server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    return f"http://127.0.0.1:{server.server_port}", store, server
