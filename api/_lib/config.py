import logging
import os
import secrets

log = logging.getLogger("unipocket")

ON_VERCEL = bool(os.getenv("VERCEL"))

DATABASE_URL = os.getenv("POSTGRES_URL") or os.getenv("DATABASE_URL")

SECRET_KEY = os.getenv("SECRET_KEY")
if not SECRET_KEY:
    if ON_VERCEL:
        raise RuntimeError("SECRET_KEY must be set in the Vercel project environment")
    # Local development only: sessions reset whenever the server restarts.
    SECRET_KEY = secrets.token_urlsafe(32)
    log.warning("SECRET_KEY not set; using a temporary key for this process")

SESSION_TTL_SECONDS = int(os.getenv("SESSION_TTL_SECONDS", 7 * 24 * 3600))

LOGIN_MAX_FAILURES = 8
LOGIN_FAILURE_WINDOW_MINUTES = 10

ALLOWED_EMAIL_DOMAIN = os.getenv("ALLOWED_EMAIL_DOMAIN", "mitwpu.edu.in")


DEFAULT_CATEGORIES = ["Food", "Travel", "Books", "Entertainment", "Other"]
FALLBACK_CATEGORY = "Other"
