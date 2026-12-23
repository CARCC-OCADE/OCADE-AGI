"""Signs a Companion release. The private key stays with the owner and in the release job's secret store, never here.

    python release.py keygen                      prints a new key pair (store the private half safely)
    python release.py sign VERSION FOLDER         writes companion.json, companion.json.sig and SHA256SUMS

`sign` reads the private key from OCADE_RELEASE_KEY. Without it only SHA256SUMS is written: people can still compare
the fingerprint, and installed copies do not update."""

from __future__ import annotations

import base64
import hashlib
import json
import os
import sys
from pathlib import Path

from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey

ASSETS = ("OCADE-Companion-Windows.exe", "OCADE-Companion-macOS.zip", "OCADE-Android.apk")


def keygen() -> tuple[str, str]:
    key = Ed25519PrivateKey.generate()
    raw = serialization.Encoding.Raw
    private = key.private_bytes(raw, serialization.PrivateFormat.Raw, serialization.NoEncryption())
    return base64.b64encode(private).decode(), base64.b64encode(key.public_key().public_bytes(raw, serialization.PublicFormat.Raw)).decode()


def sign(version: str, folder: Path, private: str = "") -> dict[str, str]:
    files = {name: hashlib.sha256((folder / name).read_bytes()).hexdigest() for name in ASSETS if (folder / name).is_file()}
    (folder / "SHA256SUMS").write_text("".join(f"{digest}  {name}\n" for name, digest in files.items()), encoding="utf-8")
    if private:
        manifest = json.dumps({"version": version, "files": files}, sort_keys=True).encode()
        (folder / "companion.json").write_bytes(manifest)
        signature = Ed25519PrivateKey.from_private_bytes(base64.b64decode(private)).sign(manifest)
        (folder / "companion.json.sig").write_bytes(base64.b64encode(signature))
    return files


if __name__ == "__main__":
    if sys.argv[1:] == ["keygen"]:
        secret, public = keygen()
        print(f"Private (secret OCADE_RELEASE_KEY, keep it safe): {secret}\nPublic (RELEASE_KEY in ocade_companion/updater.py): {public}")
    elif len(sys.argv) == 4 and sys.argv[1] == "sign":
        for name, digest in sign(sys.argv[2], Path(sys.argv[3]), os.environ.get("OCADE_RELEASE_KEY", "")).items():  # health: allow HX002 -- a secret, given only to the release job
            print(digest, name)
    else:
        sys.exit(__doc__)
