from flask import Blueprint, g, jsonify, request

from .. import db, serialize, validation as v
from ..errors import NotFound
from ..security import require_auth
from .categories import require_category

bp = Blueprint("budgets", __name__, url_prefix="/api/budgets")


@bp.get("")
@require_auth
def list_budgets():
    with db.transaction() as cur:
        cur.execute("SELECT id, category, amount_limit FROM budgets WHERE student_id = %s ORDER BY category",
                    (g.user["student_id"],))
        rows = cur.fetchall()
    return jsonify([serialize.record(r) for r in rows])


@bp.put("")
@require_auth
def upsert_budget():
    """Create or replace the monthly cap for one category."""
    data = v.body(request)
    limit = v.amount(data, "amount_limit", "Monthly limit")
    with db.transaction() as cur:
        category = require_category(cur, g.user["student_id"], v.text(data, "category", "Category", max_len=50))
        cur.execute("""INSERT INTO budgets (student_id, category, amount_limit) VALUES (%s, %s, %s)
                       ON CONFLICT (student_id, category) DO UPDATE SET amount_limit = EXCLUDED.amount_limit
                       RETURNING id, category, amount_limit""",
                    (g.user["student_id"], category, limit))
        row = cur.fetchone()
    return jsonify(serialize.record(row))


@bp.delete("/<int:budget_id>")
@require_auth
def delete_budget(budget_id):
    with db.transaction() as cur:
        cur.execute("DELETE FROM budgets WHERE id = %s AND student_id = %s", (budget_id, g.user["student_id"]))
        if cur.rowcount == 0:
            raise NotFound("Budget not found")
    return jsonify({"message": "Budget removed", "id": budget_id})
