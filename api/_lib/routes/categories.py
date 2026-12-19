from flask import Blueprint, g, jsonify, request

from .. import config, db, validation as v
from ..errors import Conflict, NotFound, ValidationError
from ..security import require_auth

bp = Blueprint("categories", __name__, url_prefix="/api/categories")


def list_for(cur, student_id):
    cur.execute("""
        SELECT c.id, c.name,
               (SELECT COUNT(*) FROM expenses e WHERE e.student_id = c.student_id AND e.category = c.name)::int
                   AS expense_count
          FROM categories c
         WHERE c.student_id = %s
         ORDER BY c.name = %s, c.id""", (student_id, config.FALLBACK_CATEGORY))
    return cur.fetchall()


def require_category(cur, student_id, name):
    """Return the stored spelling of a category, or raise if the user doesn't have it."""
    cur.execute("SELECT name FROM categories WHERE student_id = %s AND LOWER(name) = LOWER(%s)",
                (student_id, name))
    row = cur.fetchone()
    if not row:
        raise ValidationError(f"Unknown category '{name}'. Add it under Categories first.", field="category")
    return row["name"]


def _get_owned(cur, category_id):
    cur.execute("SELECT id, name FROM categories WHERE id = %s AND student_id = %s",
                (category_id, g.user["student_id"]))
    row = cur.fetchone()
    if not row:
        raise NotFound("Category not found")
    return row


def _ensure_unique(cur, name, exclude_id=None):
    cur.execute("""SELECT 1 FROM categories WHERE student_id = %s AND LOWER(name) = LOWER(%s)
                   AND id IS DISTINCT FROM %s""", (g.user["student_id"], name, exclude_id))
    if cur.fetchone():
        raise Conflict(f"You already have a category called '{name}'", field="name")


@bp.get("")
@require_auth
def list_categories():
    with db.transaction() as cur:
        return jsonify(list_for(cur, g.user["student_id"]))


@bp.post("")
@require_auth
def create_category():
    name = v.category_name(v.body(request))
    with db.transaction() as cur:
        cur.execute("SELECT COUNT(*) AS n FROM categories WHERE student_id = %s", (g.user["student_id"],))
        if cur.fetchone()["n"] >= 30:
            raise ValidationError("You can have at most 30 categories")
        _ensure_unique(cur, name)
        cur.execute("INSERT INTO categories (student_id, name) VALUES (%s, %s) RETURNING id, name",
                    (g.user["student_id"], name))
        row = cur.fetchone()
    return jsonify({**row, "expense_count": 0}), 201


@bp.patch("/<int:category_id>")
@require_auth
def rename_category(category_id):
    name = v.category_name(v.body(request))
    sid = g.user["student_id"]
    with db.transaction() as cur:
        current = _get_owned(cur, category_id)
        if current["name"] == config.FALLBACK_CATEGORY:
            raise ValidationError(f"'{config.FALLBACK_CATEGORY}' is the fallback category and can't be renamed")
        _ensure_unique(cur, name, exclude_id=category_id)
        cur.execute("UPDATE categories SET name = %s WHERE id = %s", (name, category_id))
        cur.execute("UPDATE expenses SET category = %s WHERE student_id = %s AND category = %s",
                    (name, sid, current["name"]))
        cur.execute("UPDATE budgets SET category = %s WHERE student_id = %s AND category = %s",
                    (name, sid, current["name"]))
        categories = list_for(cur, sid)
    return jsonify({"message": f"Renamed '{current['name']}' to '{name}'", "categories": categories})


@bp.delete("/<int:category_id>")
@require_auth
def delete_category(category_id):
    sid = g.user["student_id"]
    fallback = config.FALLBACK_CATEGORY
    with db.transaction() as cur:
        current = _get_owned(cur, category_id)
        if current["name"] == fallback:
            raise ValidationError(f"'{fallback}' is the fallback category and can't be deleted")
        cur.execute("INSERT INTO categories (student_id, name) VALUES (%s, %s) ON CONFLICT DO NOTHING",
                    (sid, fallback))
        cur.execute("UPDATE expenses SET category = %s WHERE student_id = %s AND category = %s",
                    (fallback, sid, current["name"]))
        moved = cur.rowcount
        cur.execute("DELETE FROM budgets WHERE student_id = %s AND category = %s", (sid, current["name"]))
        cur.execute("DELETE FROM categories WHERE id = %s", (category_id,))
        categories = list_for(cur, sid)
    message = f"Deleted '{current['name']}'"
    if moved:
        message += f"; {moved} expense{'s' if moved != 1 else ''} moved to '{fallback}'"
    return jsonify({"message": message, "categories": categories})
