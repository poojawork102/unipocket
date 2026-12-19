"""Serve built frontend + API from one process (like Vercel) for the E2E flow."""
import os
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "api"))
os.environ.setdefault("SECRET_KEY", "e2e-secret")

from flask import send_from_directory  # noqa: E402
from _lib.app import create_app  # noqa: E402

BUILD = os.path.join(ROOT, "frontend", "build")
app = create_app()


@app.get("/", defaults={"path": ""})
@app.get("/<path:path>")
def spa(path):
    if path and os.path.isfile(os.path.join(BUILD, path)):
        return send_from_directory(BUILD, path)
    return send_from_directory(BUILD, "index.html")


if __name__ == "__main__":
    app.run(port=int(os.getenv("PORT", 5055)))
