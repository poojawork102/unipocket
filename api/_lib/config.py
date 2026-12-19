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
RESET_TOKEN_TTL_SECONDS = 15 * 60
RESET_CODE_TTL_MINUTES = 10
RESET_CODE_MAX_ATTEMPTS = 5

ALLOWED_EMAIL_DOMAIN = os.getenv("ALLOWED_EMAIL_DOMAIN", "mitwpu.edu.in")

SMTP_HOST = os.getenv("SMTP_HOST", "smtp.gmail.com")
SMTP_PORT = int(os.getenv("SMTP_PORT", 587))
SMTP_EMAIL = os.getenv("SMTP_EMAIL")
SMTP_PASSWORD = os.getenv("SMTP_PASSWORD")

DEFAULT_CATEGORIES = ["Food", "Travel", "Books", "Entertainment", "Other"]
FALLBACK_CATEGORY = "Other"
