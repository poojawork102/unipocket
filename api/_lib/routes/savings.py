from flask import Blueprint, g, jsonify, request

from .. import db, serialize, validation as v
from ..errors import NotFound, ValidationError
from ..security import require_auth

bp = Blueprint("savings", __name__, url_prefix="/api/savings")

COLUMNS = "id, goal_name, target_amount, current_saved"


def _locked_goal(cur, goal_id):
    cur.execute(f"SELECT {COLUMNS} FROM savings_goals WHERE id = %s AND student_id = %s FOR UPDATE",
                (goal_id, g.user["student_id"]))
    goal = cur.fetchone()
    if not goal:
        raise NotFound("Savings goal not found")
    return goal


@bp.get("")
@require_auth
def list_goals():
    with db.transaction() as cur:
        cur.execute(f"SELECT {COLUMNS} FROM savings_goals WHERE student_id = %s ORDER BY id",
                    (g.user["student_id"],))
        rows = cur.fetchall()
    return jsonify([serialize.record(r) for r in rows])


@bp.post("")
@require_auth
def create_goal():
    data = v.body(request)
    name = v.text(data, "goal_name", "Goal name", max_len=100)
    target = v.amount(data, "target_amount", "Target amount")
    with db.transaction() as cur:
        cur.execute(f"""INSERT INTO savings_goals (student_id, goal_name, target_amount, current_saved)
                        VALUES (%s, %s, %s, 0) RETURNING {COLUMNS}""",
                    (g.user["student_id"], name, target))
        row = cur.fetchone()
    return jsonify(serialize.record(row)), 201


@bp.patch("/<int:goal_id>")
@require_auth
def update_goal(goal_id):
    data = v.body(request)
    with db.transaction() as cur:
        goal = _locked_goal(cur, goal_id)
        name = v.text(data, "goal_name", "Goal name", max_len=100) if "goal_name" in data else goal["goal_name"]
        target = v.amount(data, "target_amount", "Target amount") if "target_amount" in data else goal["target_amount"]
        if target < goal["current_saved"]:
            raise ValidationError("Target can't be lower than the amount already saved", field="target_amount")
        cur.execute(f"UPDATE savings_goals SET goal_name = %s, target_amount = %s WHERE id = %s RETURNING {COLUMNS}",
                    (name, target, goal_id))
        row = cur.fetchone()
    return jsonify(serialize.record(row))


@bp.post("/<int:goal_id>/deposit")
@require_auth
def deposit(goal_id):
    amount = v.amount(v.body(request))
    with db.transaction() as cur:
        goal = _locked_goal(cur, goal_id)
        remaining = goal["target_amount"] - goal["current_saved"]
        if remaining <= 0:
            raise ValidationError("This goal is already complete")
        if amount > remaining:
            raise ValidationError(f"Only ₹{remaining:,.2f} left to reach this goal", field="amount")
        cur.execute(f"UPDATE savings_goals SET current_saved = current_saved + %s WHERE id = %s RETURNING {COLUMNS}",
                    (amount, goal_id))
        row = cur.fetchone()
    return jsonify(serialize.record(row))


@bp.post("/<int:goal_id>/withdraw")
@require_auth
def withdraw(goal_id):
    amount = v.amount(v.body(request))
    with db.transaction() as cur:
        goal = _locked_goal(cur, goal_id)
        if amount > goal["current_saved"]:
            raise ValidationError(f"You only have ₹{goal['current_saved']:,.2f} saved in this goal", field="amount")
        cur.execute(f"UPDATE savings_goals SET current_saved = current_saved - %s WHERE id = %s RETURNING {COLUMNS}",
                    (amount, goal_id))
        row = cur.fetchone()
    return jsonify(serialize.record(row))


@bp.delete("/<int:goal_id>")
@require_auth
def delete_goal(goal_id):
    with db.transaction() as cur:
        cur.execute("DELETE FROM savings_goals WHERE id = %s AND student_id = %s", (goal_id, g.user["student_id"]))
        if cur.rowcount == 0:
            raise NotFound("Savings goal not found")
    return jsonify({"message": "Savings goal deleted", "id": goal_id})
