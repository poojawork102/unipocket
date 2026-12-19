"""Serve built frontend + API from one process (like Vercel) for the E2E flow."""
import json
import os
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "api"))
os.environ.setdefault("SECRET_KEY", "e2e-secret")

from flask import request, send_from_directory  # noqa: E402
from _lib.app import create_app  # noqa: E402

BUILD = os.path.join(ROOT, "frontend", "build")
app = create_app()

# Apply the same response headers Vercel adds in production (vercel.json), so the
# walkthrough catches anything the Content-Security-Policy would block.
with open(os.path.join(ROOT, "vercel.json")) as f:
    _HEADERS = {h["key"]: h["value"] for rule in json.load(f).get("headers", []) for h in rule["headers"]}


@app.after_request
def vercel_headers(response):
    if not request.path.startswith("/api/"):
        for key, value in _HEADERS.items():
            response.headers.setdefault(key, value)
    return response


@app.get("/", defaults={"path": ""})
@app.get("/<path:path>")
def spa(path):
    if path.startswith("api/"):
        return {"error": "Endpoint not found"}, 404
    if path and os.path.isfile(os.path.join(BUILD, path)):
        return send_from_directory(BUILD, path)
    return send_from_directory(BUILD, "index.html")


if __name__ == "__main__":
    app.run(port=int(os.getenv("PORT", 5055)))
