"""Run the API locally on http://localhost:5000.

Reads settings from api/.env (copy from Vercel with `vercel env pull api/.env`):
  POSTGRES_URL   required
  FLASK_DEBUG=1  optional, enables the reloader and debugger (never in production)
  SECRET_KEY     optional locally (sessions reset on restart without it)

Run the frontend with `cd frontend && npm start`; it proxies /api to this server.
"""
import os
import sys

ROOT = os.path.dirname(os.path.abspath(__file__))
env_path = os.path.join(ROOT, "api", ".env")
if os.path.exists(env_path):
    with open(env_path) as f:
        for line in f:
            line = line.strip()
            if line and not line.startswith("#") and "=" in line:
                key, val = line.split("=", 1)
                os.environ.setdefault(key.strip(), val.strip().strip('"'))

sys.path.insert(0, os.path.join(ROOT, "api"))
from _lib.app import create_app  # noqa: E402

if __name__ == "__main__":
    if not (os.getenv("POSTGRES_URL") or os.getenv("DATABASE_URL")):
        sys.exit("POSTGRES_URL is not set. Add it to api/.env")
    create_app().run(debug=os.getenv("FLASK_DEBUG") == "1", port=5000)
