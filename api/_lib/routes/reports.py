from datetime import date, datetime, timedelta, timezone

from flask import Blueprint, g, jsonify, request

from .. import db, insights
from ..errors import ValidationError
from ..security import require_auth

bp = Blueprint("reports", __name__, url_prefix="/api/reports")
IST = timezone(timedelta(hours=5, minutes=30))


def _params():
    period = request.args.get("period", "month")
    if period not in insights.PERIODS:
        raise ValidationError("Period must be week, month or year", field="period")
    raw = request.args.get("anchor")
    today = datetime.now(IST).date()
    try:
        anchor = date.fromisoformat(raw) if raw else today
    except ValueError:
        raise ValidationError("Anchor must be YYYY-MM-DD", field="anchor")
    if anchor.year < 2000 or anchor > today + timedelta(days=366):
        raise ValidationError("Anchor date is out of range", field="anchor")
    return period, anchor, today


def _rows(cur, student_id, start, end):
    cur.execute("""SELECT title, amount, category, date FROM expenses
                    WHERE student_id = %s AND date >= %s AND date <= %s
                    ORDER BY date DESC, id DESC LIMIT 5000""", (student_id, start, end))
    return [{"title": r["title"], "amount": float(r["amount"]), "category": r["category"], "date": r["date"]}
            for r in cur.fetchall()]


@bp.get("")
@require_auth
def report():
    period, anchor, today = _params()
    start, end = insights.period_range(period, anchor)
    prev_start, prev_end = insights.period_range(period, insights.previous_anchor(period, start))
    sid = g.user["student_id"]
    with db.transaction() as cur:
        rows = _rows(cur, sid, start, end)
        prev_total = sum(r["amount"] for r in _rows(cur, sid, prev_start, prev_end))
        cur.execute("SELECT category, amount_limit FROM budgets WHERE student_id = %s", (sid,))
        budgets = {r["category"]: float(r["amount_limit"]) for r in cur.fetchall()}
        cur.execute("SELECT goal_name, target_amount, current_saved FROM savings_goals WHERE student_id = %s", (sid,))
        goals = [{"name": r["goal_name"], "target": float(r["target_amount"]), "saved": float(r["current_saved"])}
                 for r in cur.fetchall()]
    summary = insights.summarize(rows, start, end, today)
    return jsonify({
        "period": period, "start": start.isoformat(), "end": end.isoformat(),
        "previous_total": round(prev_total, 2), **summary,
        "savings_total": round(sum(x["saved"] for x in goals), 2),
        "budget_total": round(sum(budgets.values()), 2) if period == "month" else None,
        "transactions": [{"date": r["date"].isoformat(), "title": r["title"], "category": r["category"],
                          "amount": r["amount"]} for r in rows],
        "insights": insights.build_insights(period, rows, summary, prev_total, budgets, goals, start, end, today),
    })
