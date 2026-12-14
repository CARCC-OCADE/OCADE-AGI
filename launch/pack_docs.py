"""Package the hosted English build for bounded KV reads, including already compressed assets."""
import gzip
import hashlib
import json
import mimetypes
from pathlib import Path

root = Path('website/build')
if not (root / 'index.html').is_file():
    raise SystemExit("Missing documentation build")
out = Path('docs-packs')
out.mkdir(exist_ok=True)
index = {}


def flush(parts, data):
    if not parts:
        return
    digest = hashlib.sha256(data).hexdigest()
    (out / digest).write_bytes(data)
    for name, span in parts.items():
        index[name] = [digest, *span]


def build():
    data, parts = bytearray(), {}
    for path in sorted(root.rglob('*')):
        if not path.is_file() or path.suffix == '.map':
            continue
        raw = path.read_bytes()
        compressed = gzip.compress(raw, compresslevel=6, mtime=0)
        use_gzip = len(compressed) < len(raw)
        payload = compressed if use_gzip else raw
        if len(data) + len(payload) > 900000:
            flush(parts, data)
            data, parts = bytearray(), {}
        name = 'docs/' + path.relative_to(root).as_posix()
        mime = mimetypes.guess_type(path.name)[0] or 'application/octet-stream'
        if mime.startswith('text/'):
            mime += '; charset=utf-8'
        parts[name] = [len(data), len(payload), mime, use_gzip]
        data.extend(payload)
    flush(parts, data)
    (out / 'site-index.json').write_text(json.dumps(index, separators=(',', ':')))


if __name__ == '__main__':
    build()
