"""Plain-rule spending summaries and money-saving guidance. No network, no AI service."""
import calendar
from collections import defaultdict
from datetime import date, timedelta

PERIODS = ("week", "month", "year")
SMALL_TXN = 100


def period_range(period, anchor):
    """Inclusive (start, end) of the week (Mon-Sun), month or year containing anchor."""
    if period == "week":
        start = anchor - timedelta(days=anchor.weekday())
        return start, start + timedelta(days=6)
    if period == "month":
        return anchor.replace(day=1), anchor.replace(day=calendar.monthrange(anchor.year, anchor.month)[1])
    return date(anchor.year, 1, 1), date(anchor.year, 12, 31)


def previous_anchor(period, start):
    return start - timedelta(days=1)


def summarize(rows, start, end, today):
    """rows: dicts with title, amount (float), category, date (date). Returns totals for [start, end]."""
    total = sum(r["amount"] for r in rows)
    by_cat = defaultdict(float)
    for r in rows:
        by_cat[r["category"]] += r["amount"]
    elapsed = max(1, (min(today, end) - start).days + 1)
    return {
        "total": round(total, 2),
        "count": len(rows),
        "daily_average": round(total / elapsed, 2),
        "elapsed_days": elapsed,
        "period_days": (end - start).days + 1,
        "by_category": [{"category": c, "amount": round(a, 2), "percent": round(a / total * 100, 1) if total else 0}
                        for c, a in sorted(by_cat.items(), key=lambda kv: -kv[1])],
        "top_expenses": [{"title": r["title"], "amount": r["amount"], "category": r["category"], "date": r["date"].isoformat()}
                         for r in sorted(rows, key=lambda r: -r["amount"])[:5]],
    }


def build_insights(period, rows, summary, previous_total, budgets, goals, start, end, today):
    """Return a list of {kind: 'warn'|'tip'|'good', text}. Most useful first, capped at 6."""
    out = []
    total = summary["total"]
    label = {"week": "week", "month": "month", "year": "year"}[period]
    if total == 0:
        return [{"kind": "tip", "text": f"Nothing logged this {label} yet. Log expenses as you go, or use the mic, and tips will appear here."}]

    # 1. Compared with the last period
    if previous_total > 0:
        change = (total - previous_total) / previous_total * 100
        if change >= 15:
            out.append({"kind": "warn", "text": f"You spent {change:.0f}% more than last {label} (₹{total:,.0f} vs ₹{previous_total:,.0f})."})
        elif change <= -10:
            out.append({"kind": "good", "text": f"Nice: spending is down {abs(change):.0f}% from last {label}. Move the difference into a savings goal."})

    # 2. Budget caps (month view only: caps are monthly)
    if period == "month" and budgets:
        spent = {c["category"]: c["amount"] for c in summary["by_category"]}
        over = [(c, spent.get(c, 0) - lim) for c, lim in budgets.items() if spent.get(c, 0) > lim]
        if over:
            worst = max(over, key=lambda x: x[1])
            out.append({"kind": "warn", "text": f"Over budget in {', '.join(c for c, _ in over)}. {worst[0]} is ₹{worst[1]:,.0f} past its cap."})
        elif today <= end:
            cap_total = sum(budgets.values())
            projected = summary["daily_average"] * summary["period_days"]
            if cap_total and projected > cap_total:
                out.append({"kind": "warn", "text": f"At this pace you'll spend about ₹{projected:,.0f} this month against caps of ₹{cap_total:,.0f}. Ease off for the rest of the month."})
            elif cap_total:
                out.append({"kind": "good", "text": f"On track: projected ₹{projected:,.0f} against caps of ₹{cap_total:,.0f}."})
    elif period == "month" and not budgets:
        out.append({"kind": "tip", "text": "Set category budgets in Budgets & Savings. People who set a cap overspend far less."})

    # 3. Small purchases that add up
    small = defaultdict(lambda: [0, 0.0])
    for r in rows:
        if r["amount"] < SMALL_TXN:
            small[r["category"]][0] += 1
            small[r["category"]][1] += r["amount"]
    if small:
        cat, (n, amt) = max(small.items(), key=lambda kv: kv[1][1])
        if n >= 6:
            out.append({"kind": "tip", "text": f"{n} small {cat} purchases under ₹{SMALL_TXN} added up to ₹{amt:,.0f}. Cutting a third of them saves about ₹{amt / 3:,.0f} a {label}."})

    # 4. One category dominates
    top = summary["by_category"][0]
    if top["percent"] >= 45 and len(summary["by_category"]) > 1:
        out.append({"kind": "tip", "text": f"{top['category']} is {top['percent']:.0f}% of your spending (₹{top['amount']:,.0f}). A 10% cut there saves ₹{top['amount'] * 0.1:,.0f}."})

    # 5. Busiest weekday
    if period != "week" and len(rows) >= 8:
        by_day = defaultdict(float)
        for r in rows:
            by_day[r["date"].weekday()] += r["amount"]
        day, amt = max(by_day.items(), key=lambda kv: kv[1])
        if amt / total >= 0.3:
            out.append({"kind": "tip", "text": f"{calendar.day_name[day]}s are your biggest spending day ({amt / total * 100:.0f}% of the total). Plan those days ahead."})

    # 6. Savings goals
    if not goals:
        out.append({"kind": "tip", "text": "Create a savings goal and move a fixed amount into it the day your money arrives. Saving first beats saving what is left."})
    else:
        nearest = max(goals, key=lambda g: g["saved"] / g["target"] if g["target"] else 0)
        if nearest["target"] and nearest["saved"] < nearest["target"]:
            left = nearest["target"] - nearest["saved"]
            out.append({"kind": "tip", "text": f"'{nearest['name']}' needs ₹{left:,.0f} more. Putting this {label}'s savings from smaller purchases there gets you closer."})
    return out[:6]
