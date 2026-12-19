"""Rule-based money coach. Answers from the user's own data for the current month."""
import random
import re
from datetime import datetime, timedelta, timezone

from flask import Blueprint, g, jsonify, request

from .. import db, expense_parser, validation as v
from ..security import require_auth

bp = Blueprint("coach", __name__, url_prefix="/api/coach")

IST = timezone(timedelta(hours=5, minutes=30))
AMOUNT_RE = re.compile(r"(?:₹|rs\.?|inr)\s*(\d+(?:\.\d{1,2})?)|(\d+(?:\.\d{1,2})?)\s*(?:₹|rs\.?|rupees|inr)|\bspend\s+(\d+(?:\.\d{1,2})?)")


def _snapshot(cur, student_id):
    month = datetime.now(IST).strftime("%Y-%m")
    cur.execute("""SELECT category, SUM(amount) AS spent FROM expenses
                    WHERE student_id = %s AND to_char(date, 'YYYY-MM') = %s
                    GROUP BY category""", (student_id, month))
    spent = {r["category"]: float(r["spent"]) for r in cur.fetchall()}
    cur.execute("SELECT category, amount_limit FROM budgets WHERE student_id = %s", (student_id,))
    limits = {r["category"]: float(r["amount_limit"]) for r in cur.fetchall()}
    cur.execute("SELECT goal_name, target_amount, current_saved FROM savings_goals WHERE student_id = %s",
                (student_id,))
    goals = cur.fetchall()
    return spent, limits, goals


def _match_category(message, names):
    lowered = message.lower()
    return next((n for n in names if n.lower() in lowered), None)


def tip_for(spent, limits):
    total = sum(spent.values())
    over = [c for c, lim in limits.items() if spent.get(c, 0) > lim]
    if over:
        return f"You're over budget in {', '.join(over)} this month. Pause non-essential spending there."
    near = [c for c, lim in limits.items() if lim and spent.get(c, 0) / lim >= 0.8]
    if near:
        return f"Heads up: you've used over 80% of your {', '.join(near)} budget this month."
    if total == 0:
        return "No expenses logged this month yet. Log your first one to start seeing insights."
    if not limits:
        return f"You've spent ₹{total:,.0f} this month. Set budget caps to track how you're doing."
    top = max(spent, key=spent.get)
    return f"You've spent ₹{total:,.0f} this month, most of it on {top}. You're within all your caps."


def reply_for(message, name, spent, limits, goals):
    total = sum(spent.values())
    lowered = message.lower()
    match = AMOUNT_RE.search(lowered)
    if match:
        planned = float(next(x for x in match.groups() if x))
        category = _match_category(lowered, limits)
        if category:
            left = limits[category] - spent.get(category, 0)
            if planned > left:
                return (f"You have ₹{max(left, 0):,.0f} left in {category} this month, "
                        f"so ₹{planned:,.0f} would put you over your cap.")
            return f"₹{planned:,.0f} fits: you'd still have ₹{left - planned:,.0f} left in {category}."
        if limits:
            left = sum(limits.values()) - total
            verdict = "fits within" if planned <= left else "would exceed"
            return f"₹{planned:,.0f} {verdict} your remaining monthly budget of ₹{max(left, 0):,.0f}."
        return f"That would bring this month's spending to ₹{total + planned:,.0f}. Set budget caps for a clearer answer."

    if any(k in lowered for k in ("budget", "limit", "cap")):
        if not limits:
            return "You haven't set any budget caps yet. Add them in Budgets & Savings."
        lines = [f"- {c}: ₹{spent.get(c, 0):,.0f} of ₹{lim:,.0f}" + (" (over!)" if spent.get(c, 0) > lim else "")
                 for c, lim in limits.items()]
        return "This month's budgets:\n" + "\n".join(lines)

    if any(k in lowered for k in ("save", "saving", "goal", "jar")):
        if not goals:
            return "No savings goals yet. Create one in Budgets & Savings."
        lines = [f"- {s['goal_name']}: ₹{float(s['current_saved']):,.0f} of ₹{float(s['target_amount']):,.0f}"
                 for s in goals]
        return "Savings progress:\n" + "\n".join(lines)

    category = _match_category(lowered, set(spent) | set(limits))
    if category:
        line = f"You've spent ₹{spent.get(category, 0):,.0f} on {category} this month"
        if category in limits:
            return line + f" out of a ₹{limits[category]:,.0f} cap."
        return line + ". Set a cap for it to keep it in check."

    if any(k in lowered for k in ("spent", "total", "how much")):
        return f"You've spent ₹{total:,.0f} so far this month."

    return random.choice([
        f"Hi {name}! Ask me things like 'Can I spend ₹500 on Food?' or 'How are my budgets?'",
        f"You've spent ₹{total:,.0f} this month. Ask me about your budgets or savings goals.",
    ])


@bp.get("/tip")
@require_auth
def tip():
    with db.transaction() as cur:
        spent, limits, _ = _snapshot(cur, g.user["student_id"])
    return jsonify({"tip": tip_for(spent, limits)})


@bp.post("/chat")
@require_auth
def chat():
    message = v.text(v.body(request), "message", "Message", max_len=500)
    with db.transaction() as cur:
        spent, limits, goals = _snapshot(cur, g.user["student_id"])
        cur.execute("SELECT name FROM categories WHERE student_id = %s ORDER BY name", (g.user["student_id"],))
        category_names = [r["name"] for r in cur.fetchall()]
    # "I spent 250 on lunch" becomes a draft the client asks the user to confirm. Nothing is saved here.
    draft = expense_parser.parse_expense(message, category_names, today=datetime.now(IST).date())
    if draft:
        where = f" in {draft['category']}" if draft["category"] else ""
        return jsonify({"reply": f"Log ₹{draft['amount']:g} for {draft['title']}{where}?", "expense": draft,
                        "categories": category_names})
    first_name = g.user["name"].split()[0]
    return jsonify({"reply": reply_for(message, first_name, spent, limits, goals)})
