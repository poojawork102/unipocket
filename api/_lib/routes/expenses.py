from datetime import date

from flask import Blueprint, g, jsonify, request

from .. import db, serialize, validation as v
from ..errors import NotFound, ValidationError
from ..security import require_auth
from .categories import require_category

bp = Blueprint("expenses", __name__, url_prefix="/api/expenses")

COLUMNS = "id, title, amount, category, date"
MAX_LIST_ROWS = 1000


@bp.get("")
@require_auth
def list_expenses():
    month = v.month(request.args.get("month"))
    sql = f"SELECT {COLUMNS} FROM expenses WHERE student_id = %s"
    params = [g.user["student_id"]]
    if month:
        # A date range (not to_char) so Postgres can use the (student_id, date) index.
        year, mon = (int(part) for part in month.split("-"))
        start = date(year, mon, 1)
        end = date(year + (mon == 12), mon % 12 + 1, 1)
        sql += " AND date >= %s AND date < %s"
        params += [start, end]
    # Hard cap so an "all time" request can never return an unbounded payload.
    sql += " ORDER BY date DESC, id DESC LIMIT %s"
    params.append(MAX_LIST_ROWS)
    with db.transaction() as cur:
        cur.execute(sql, params)
        rows = cur.fetchall()
    return jsonify([serialize.record(r) for r in rows])


@bp.post("")
@require_auth
def create_expense():
    data = v.body(request)
    title = v.text(data, "title", "Title", max_len=100)
    amount = v.amount(data)
    day = v.expense_date(data)
    with db.transaction() as cur:
        category = require_category(cur, g.user["student_id"], v.text(data, "category", "Category", max_len=50))
        cur.execute(f"""INSERT INTO expenses (student_id, title, amount, category, date)
                        VALUES (%s, %s, %s, %s, %s) RETURNING {COLUMNS}""",
                    (g.user["student_id"], title, amount, category, day))
        row = cur.fetchone()
    return jsonify(serialize.record(row)), 201


@bp.patch("/<int:expense_id>")
@require_auth
def update_expense(expense_id):
    data = v.body(request)
    updates = {}
    if "title" in data:
        updates["title"] = v.text(data, "title", "Title", max_len=100)
    if "amount" in data:
        updates["amount"] = v.amount(data)
    if "date" in data:
        updates["date"] = v.expense_date(data)
    with db.transaction() as cur:
        if "category" in data:
            updates["category"] = require_category(
                cur, g.user["student_id"], v.text(data, "category", "Category", max_len=50))
        if not updates:
            raise ValidationError("Nothing to update")
        assignments = ", ".join(f"{col} = %s" for col in updates)
        cur.execute(f"UPDATE expenses SET {assignments} WHERE id = %s AND student_id = %s RETURNING {COLUMNS}",
                    (*updates.values(), expense_id, g.user["student_id"]))
        row = cur.fetchone()
    if not row:
        raise NotFound("Expense not found")
    return jsonify(serialize.record(row))


@bp.delete("/<int:expense_id>")
@require_auth
def delete_expense(expense_id):
    with db.transaction() as cur:
        cur.execute("DELETE FROM expenses WHERE id = %s AND student_id = %s", (expense_id, g.user["student_id"]))
        if cur.rowcount == 0:
            raise NotFound("Expense not found")
    return jsonify({"message": "Expense deleted", "id": expense_id})
