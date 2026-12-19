import threading
import time
from collections import defaultdict, deque
from functools import wraps

from flask import g, request
from itsdangerous import BadSignature, SignatureExpired, URLSafeTimedSerializer

from . import config, db
from .errors import TooManyRequests, Unauthorized

_sessions = URLSafeTimedSerializer(config.SECRET_KEY, salt="unipocket.session")
_resets = URLSafeTimedSerializer(config.SECRET_KEY, salt="unipocket.password-reset")


def issue_session_token(user):
    return _sessions.dumps({"sid": user["student_id"], "v": user["token_version"]})


def issue_reset_token(user, code_id):
    return _resets.dumps({"sid": user["student_id"], "v": user["token_version"], "code": code_id})


def read_reset_token(token):
    try:
        return _resets.loads(token, max_age=config.RESET_TOKEN_TTL_SECONDS)
    except SignatureExpired:
        raise Unauthorized("Your reset session expired. Please request a new code.")
    except (BadSignature, TypeError):
        raise Unauthorized("Invalid reset session. Please request a new code.")


def require_auth(view):
    """Resolve the bearer token to a user row in g.user, or reject with 401.

    The token carries the user's token_version; bumping it in the database
    (password change or reset) invalidates every older session.
    """
    @wraps(view)
    def wrapper(*args, **kwargs):
        header = request.headers.get("Authorization", "")
        scheme, _, token = header.partition(" ")
        if scheme.lower() != "bearer" or not token:
            raise Unauthorized("Please log in to continue")
        try:
            claims = _sessions.loads(token, max_age=config.SESSION_TTL_SECONDS)
        except SignatureExpired:
            raise Unauthorized("Your session has expired. Please log in again.")
        except BadSignature:
            raise Unauthorized("Invalid session. Please log in again.")

        with db.transaction() as cur:
            cur.execute("""SELECT student_id, name, email, contact_number, setup_completed, token_version
                             FROM users WHERE student_id = %s""", (claims.get("sid"),))
            user = cur.fetchone()
        if not user or user["token_version"] != claims.get("v"):
            raise Unauthorized("Your session has ended. Please log in again.")
        g.user = user
        return view(*args, **kwargs)
    return wrapper


class RateLimiter:
    """Sliding-window limiter, per server instance.

    Serverless instances do not share memory, so this only blunts bursts.
    Limits that must hold globally (reset-code attempts) live in the database.
    """

    def __init__(self):
        self._hits = defaultdict(deque)
        self._lock = threading.Lock()

    def check(self, key, limit, window_seconds):
        now = time.monotonic()
        with self._lock:
            hits = self._hits[key]
            while hits and now - hits[0] > window_seconds:
                hits.popleft()
            if len(hits) >= limit:
                raise TooManyRequests("Too many attempts. Please wait a minute and try again.")
            hits.append(now)

    def reset(self):
        with self._lock:
            self._hits.clear()


limiter = RateLimiter()


def client_ip():
    forwarded = request.headers.get("X-Forwarded-For", "")
    return forwarded.split(",")[0].strip() or request.remote_addr or "unknown"
