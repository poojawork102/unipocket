from flask import Blueprint, jsonify, request
from psycopg2 import errors as pg_errors
from werkzeug.security import check_password_hash, generate_password_hash

from .. import config, db, security, serialize, validation as v
from ..errors import ApiError, Conflict, TooManyRequests, Unauthorized, ValidationError

bp = Blueprint("auth", __name__, url_prefix="/api/auth")

# Compared against when the email is unknown, so response time does not reveal
# whether an account exists.
_DUMMY_HASH = generate_password_hash("not-a-real-password")


@bp.post("/register")
def register():
    security.limiter.check(f"register:{security.client_ip()}", limit=10, window_seconds=60)
    data = v.body(request)
    name = v.text(data, "name", "Full name", min_len=2, max_len=100)
    student_id = v.student_id(data)
    email = v.email(data)
    contact = v.phone(data)
    password = v.new_password(data)

    try:
        with db.transaction() as cur:
            cur.execute("SELECT student_id, email FROM users WHERE student_id = %s OR email = %s",
                        (student_id, email))
            existing = cur.fetchone()
            if existing:
                if existing["email"] == email:
                    raise Conflict("An account with this email already exists. Try logging in.", field="email")
                raise Conflict("An account with this Student ID already exists.", field="student_id")
            cur.execute("""INSERT INTO users (student_id, name, email, password, contact_number)
                           VALUES (%s, %s, %s, %s, %s)""",
                        (student_id, name, email, generate_password_hash(password), contact))
            cur.executemany("INSERT INTO categories (student_id, name) VALUES (%s, %s)",
                            [(student_id, c) for c in config.DEFAULT_CATEGORIES])
    except pg_errors.UniqueViolation:
        # Lost a race with a concurrent registration for the same email or ID.
        raise Conflict("An account with this email or Student ID already exists.")

    return jsonify({"message": "Account created. You can now log in.", "email": email}), 201


@bp.post("/login")
def login():
    data = v.body(request)
    email = v.login_email(data)
    password = data.get("password")
    if not isinstance(password, str) or not password:
        raise ValidationError("Password is required", field="password")
    security.limiter.check(f"login:{security.client_ip()}:{email}", limit=10, window_seconds=60)

    # Failed attempts are stored in the database so the limit holds across
    # serverless instances (an in-memory counter would reset per instance).
    with db.transaction() as cur:
        cur.execute("""SELECT COUNT(*) AS n FROM login_failures
                        WHERE email = %s AND created_at > NOW() - make_interval(mins => %s)""",
                    (email, config.LOGIN_FAILURE_WINDOW_MINUTES))
        if cur.fetchone()["n"] >= config.LOGIN_MAX_FAILURES:
            raise TooManyRequests("Too many failed attempts. Please wait a few minutes and try again.")
        cur.execute("SELECT * FROM users WHERE email = %s", (email,))
        user = cur.fetchone()

    if not user or not check_password_hash(user["password"] if user else _DUMMY_HASH, password):
        # Committed in its own transaction: raising below would roll back the insert.
        with db.transaction() as cur:
            cur.execute("DELETE FROM login_failures WHERE created_at < NOW() - INTERVAL '1 day'")
            cur.execute("INSERT INTO login_failures (email) VALUES (%s)", (email,))
        raise Unauthorized("Incorrect email or password")

    with db.transaction() as cur:
        cur.execute("DELETE FROM login_failures WHERE email = %s", (email,))

    return jsonify({"token": security.issue_session_token(user), "user": serialize.user(user)})
