from flask import Blueprint, g, jsonify, request
from werkzeug.security import check_password_hash, generate_password_hash

from .. import db, security, serialize, validation as v
from ..errors import Conflict, ValidationError
from ..security import require_auth

bp = Blueprint("profile", __name__, url_prefix="/api/me")


@bp.get("")
@require_auth
def me():
    return jsonify(serialize.user(g.user))


@bp.patch("")
@require_auth
def update_profile():
    data = v.body(request)
    updates = {}
    if "name" in data:
        updates["name"] = v.text(data, "name", "Full name", min_len=2, max_len=100)
    if "contact_number" in data:
        updates["contact_number"] = v.phone(data)
    if "email" in data:
        updates["email"] = v.email(data)
    if not updates:
        raise ValidationError("Nothing to update")

    with db.transaction() as cur:
        if "email" in updates and updates["email"] != g.user["email"]:
            cur.execute("SELECT 1 FROM users WHERE email = %s AND student_id <> %s",
                        (updates["email"], g.user["student_id"]))
            if cur.fetchone():
                raise Conflict("Another account already uses this email", field="email")
        assignments = ", ".join(f"{col} = %s" for col in updates)
        cur.execute(f"UPDATE users SET {assignments} WHERE student_id = %s RETURNING *",
                    (*updates.values(), g.user["student_id"]))
        user = cur.fetchone()
    return jsonify({"message": "Profile updated", "user": serialize.user(user)})


@bp.post("/password")
@require_auth
def change_password():
    data = v.body(request)
    current = data.get("current_password")
    if not isinstance(current, str) or not current:
        raise ValidationError("Current password is required", field="current_password")
    new = v.new_password(data, "new_password")

    with db.transaction() as cur:
        cur.execute("SELECT password FROM users WHERE student_id = %s", (g.user["student_id"],))
        if not check_password_hash(cur.fetchone()["password"], current):
            raise ValidationError("Current password is incorrect", field="current_password")
        cur.execute("""UPDATE users SET password = %s, token_version = token_version + 1
                        WHERE student_id = %s RETURNING *""",
                    (generate_password_hash(new), g.user["student_id"]))
        user = cur.fetchone()
    # Other devices are signed out; this one gets a fresh session.
    return jsonify({"message": "Password changed", "token": security.issue_session_token(user),
                    "user": serialize.user(user)})


@bp.put("/setup")
@require_auth
def set_setup_state():
    data = v.body(request)
    completed = data.get("completed")
    if not isinstance(completed, bool):
        raise ValidationError("completed must be true or false", field="completed")
    with db.transaction() as cur:
        cur.execute("UPDATE users SET setup_completed = %s WHERE student_id = %s RETURNING *",
                    (completed, g.user["student_id"]))
        user = cur.fetchone()
    return jsonify({"user": serialize.user(user)})
