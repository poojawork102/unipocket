from datetime import date, datetime, timedelta, timezone

import pytest

from _lib import insights

IST = timezone(timedelta(hours=5, minutes=30))
TODAY = datetime.now(IST).date()


def add(api, title, amount, category="Food", day=None):
    res = api.post("/api/expenses", {"title": title, "amount": amount, "category": category,
                                      "date": (day or TODAY).isoformat()})
    assert res.status_code == 201, res.get_json()


def test_period_ranges():
    assert insights.period_range("week", date(2026, 12, 19)) == (date(2026, 12, 14), date(2026, 12, 20))
    assert insights.period_range("month", date(2026, 2, 10)) == (date(2026, 2, 1), date(2026, 2, 28))
    assert insights.period_range("year", date(2026, 6, 1)) == (date(2026, 1, 1), date(2026, 12, 31))


def test_report_totals_and_categories(api):
    add(api, "Lunch", 100)
    add(api, "Bus", 50, "Travel")
    body = api.get("/api/reports?period=month").get_json()
    assert body["total"] == 150 and body["count"] == 2
    assert [c["category"] for c in body["by_category"]] == ["Food", "Travel"]
    assert body["by_category"][0]["percent"] == pytest.approx(66.7, abs=0.1)
    assert body["top_expenses"][0]["title"] == "Lunch"


def test_week_and_year_views_and_empty_period(api):
    add(api, "Lunch", 100)
    assert api.get("/api/reports?period=week").get_json()["total"] == 100
    assert api.get("/api/reports?period=year").get_json()["total"] == 100
    empty = api.get("/api/reports?period=month&anchor=2020-01-15").get_json()
    assert empty["total"] == 0 and empty["insights"][0]["kind"] == "tip"


def test_previous_period_comparison_drives_an_insight(api):
    first = TODAY.replace(day=1)
    last_month = first - timedelta(days=3)
    add(api, "Old", 100, day=last_month)
    add(api, "New", 400)
    body = api.get("/api/reports?period=month").get_json()
    assert body["previous_total"] == 100
    assert any("more than last month" in i["text"] for i in body["insights"])


def test_small_purchases_insight(api):
    for i in range(7):
        add(api, f"Chai {i}", 20)
    texts = [i["text"] for i in api.get("/api/reports?period=month").get_json()["insights"]]
    assert any("small Food purchases" in t for t in texts)


def test_over_budget_insight(api):
    api.put("/api/budgets", {"category": "Food", "amount_limit": 100})
    add(api, "Feast", 500)
    texts = [i["text"] for i in api.get("/api/reports?period=month").get_json()["insights"]]
    assert any("Over budget in Food" in t for t in texts)


@pytest.mark.parametrize("query", ["period=decade", "period=month&anchor=nope", "period=month&anchor=1999-01-01",
                                   "period=month&anchor=2999-01-01"])
def test_bad_params_are_rejected(api, query):
    assert api.get("/api/reports?" + query).status_code == 400


def test_reports_require_auth_and_are_private(client, api, other_api):
    add(api, "Secret lunch", 123)
    assert client.get("/api/reports").status_code == 401
    assert other_api.get("/api/reports?period=month").get_json()["total"] == 0
    assert other_api.get("/api/reports?period=month").get_json()["transactions"] == []


def test_report_lists_every_transaction_for_the_pdf(api):
    add(api, "A", 10); add(api, "B", 20, "Travel")
    body = api.get("/api/reports?period=month").get_json()
    assert sorted(t["title"] for t in body["transactions"]) == ["A", "B"]
