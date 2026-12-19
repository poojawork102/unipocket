import secrets

from flask import Blueprint, jsonify, request
from psycopg2 import errors as pg_errors
from werkzeug.security import check_password_hash, generate_password_hash

from .. import config, db, emailer, security, serialize, validation as v
from ..errors import ApiError, Conflict, Unauthorized, ValidationError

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

    with db.transaction() as cur:
        cur.execute("SELECT * FROM users WHERE email = %s", (email,))
        user = cur.fetchone()

    if not user:
        check_password_hash(_DUMMY_HASH, password)
        raise Unauthorized("Incorrect email or password")
    if not check_password_hash(user["password"], password):
        raise Unauthorized("Incorrect email or password")

    return jsonify({"token": security.issue_session_token(user), "user": serialize.user(user)})


@bp.post("/forgot-password")
def forgot_password():
    data = v.body(request)
    email = v.login_email(data)
    security.limiter.check(f"forgot:{email}", limit=3, window_seconds=600)
    security.limiter.check(f"forgot-ip:{security.client_ip()}", limit=10, window_seconds=600)

    if not emailer.is_configured():
        raise ApiError("Password reset by email is not available right now. Please contact support.", status=503)

    generic = {"message": "If an account exists for this email, a 6-digit code has been sent."}
    with db.transaction() as cur:
        cur.execute("SELECT student_id, name, email FROM users WHERE email = %s", (email,))
        user = cur.fetchone()
        if not user:
            return jsonify(generic)
        code = f"{secrets.randbelow(1_000_000):06d}"
        cur.execute("UPDATE password_reset_codes SET consumed = TRUE WHERE student_id = %s AND NOT consumed",
                    (user["student_id"],))
        cur.execute("""INSERT INTO password_reset_codes (student_id, code_hash, expires_at)
                       VALUES (%s, %s, NOW() + make_interval(mins => %s))""",
                    (user["student_id"], generate_password_hash(code), config.RESET_CODE_TTL_MINUTES))

    try:
        emailer.send_reset_code(user["email"], user["name"], code)
    except Exception:
        config.log.exception("failed to send reset email")
        raise ApiError("We couldn't send the email right now. Please try again shortly.", status=503)
    return jsonify(generic)


@bp.post("/verify-code")
def verify_code():
    data = v.body(request)
    email = v.login_email(data)
    code = str(data.get("code") or "").strip()
    if not code.isdigit() or len(code) != 6:
        raise ValidationError("Enter the 6-digit code from your email", field="code")

    invalid = ValidationError("That code is invalid or has expired. Request a new one.", field="code")
    with db.transaction() as cur:
        cur.execute("SELECT student_id, token_version FROM users WHERE email = %s", (email,))
        user = cur.fetchone()
        if not user:
            raise invalid
        cur.execute("""SELECT id, code_hash, attempts FROM password_reset_codes
                        WHERE student_id = %s AND NOT consumed AND expires_at > NOW()
                        ORDER BY id DESC LIMIT 1 FOR UPDATE""", (user["student_id"],))
        record = cur.fetchone()
        if not record or record["attempts"] >= config.RESET_CODE_MAX_ATTEMPTS:
            raise invalid
        if not check_password_hash(record["code_hash"], code):
            cur.execute("UPDATE password_reset_codes SET attempts = attempts + 1 WHERE id = %s", (record["id"],))
            remaining = config.RESET_CODE_MAX_ATTEMPTS - record["attempts"] - 1
            # Commit the failed attempt before reporting it.
            failure = ValidationError(
                f"Incorrect code. {remaining} attempt{'s' if remaining != 1 else ''} left." if remaining > 0
                else "Too many incorrect attempts. Request a new code.", field="code")
        else:
            failure = None
    if failure:
        raise failure
    return jsonify({"reset_token": security.issue_reset_token(user, record["id"])})


@bp.post("/reset-password")
def reset_password():
    data = v.body(request)
    claims = security.read_reset_token(data.get("reset_token"))
    password = v.new_password(data, "new_password")

    with db.transaction() as cur:
        cur.execute("""UPDATE password_reset_codes SET consumed = TRUE
                        WHERE id = %s AND student_id = %s AND NOT consumed""",
                    (claims.get("code"), claims.get("sid")))
        if cur.rowcount != 1:
            raise Unauthorized("This reset link was already used. Please request a new code.")
        cur.execute("""UPDATE users SET password = %s, token_version = token_version + 1
                        WHERE student_id = %s AND token_version = %s""",
                    (generate_password_hash(password), claims.get("sid"), claims.get("v")))
        if cur.rowcount != 1:
            raise Unauthorized("This reset session is no longer valid. Please request a new code.")

    return jsonify({"message": "Password updated. You can now log in with your new password."})
