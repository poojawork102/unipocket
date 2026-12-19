from datetime import date

import pytest

from _lib.expense_parser import parse_expense

CATS = ["Food", "Travel", "Books", "Entertainment", "Other", "Gym"]
TODAY = date(2026, 12, 19)


def parse(text):
    return parse_expense(text, CATS, today=TODAY)


@pytest.mark.parametrize("text,amount,category,day", [
    ("I spent 250 on lunch", 250, "Food", "2026-12-19"),
    ("paid ₹40 for chai yesterday", 40, "Food", "2026-12-18"),
    ("spent two hundred fifty rupees on uber", 250, "Travel", "2026-12-19"),
    ("bought books for 1.5k", 1500, "Books", "2026-12-19"),
    ("spent 5k on gym 3 days ago", 5000, "Gym", "2026-12-16"),
    ("paid 60 auto today", 60, "Travel", "2026-12-19"),
    ("spent a hundred on snacks", 100, "Food", "2026-12-19"),
    ("had coffee 80", 80, "Food", "2026-12-19"),
    ("I spent 1,200 rupees on movie", 1200, "Entertainment", "2026-12-19"),
    ("spent 99.50 on pizza", 99.5, "Food", "2026-12-19"),
    ("spent one thousand five hundred on train ticket", 1500, "Travel", "2026-12-19"),
])
def test_parses_spoken_expenses(text, amount, category, day):
    draft = parse(text)
    assert draft["amount"] == amount and draft["category"] == category and draft["date"] == day


@pytest.mark.parametrize("text", [
    "Can I spend 500 on food?", "how much did I spend", "how are my budgets", "should I buy a laptop for 50000",
    "hello", "", "spent money", "I am 21 years old", "will I be over budget if I spend 300",
])
def test_questions_and_chatter_are_not_logged(text):
    assert parse(text) is None


def test_unknown_item_falls_back_to_other_and_generic_title():
    draft = parse("I spent 20 rupees")
    assert draft["category"] == "Other" and draft["title"] == "Expense"


def test_no_other_category_leaves_it_for_the_user_to_pick():
    assert parse_expense("spent 20 on stuff", ["Food"], today=TODAY)["category"] is None


def test_absurd_amounts_are_not_drafted():
    assert parse("spent 99999999 on food") is None


def test_hostile_text_is_treated_as_plain_text():
    draft = parse("spent 50 on <script>alert(1)</script> chai")
    assert draft["amount"] == 50 and draft["category"] == "Food"


def test_chat_returns_draft_and_saves_nothing(api):
    res = api.post("/api/coach/chat", {"message": "I spent 250 on lunch"})
    body = res.get_json()
    assert res.status_code == 200
    assert body["expense"]["amount"] == 250 and body["expense"]["category"] == "Food"
    assert "Other" in body["categories"]
    assert api.get("/api/expenses").get_json() == []


def test_chat_question_still_gets_a_normal_reply(api):
    body = api.post("/api/coach/chat", {"message": "Can I spend 500 on Food?"}).get_json()
    assert "expense" not in body and body["reply"]


def test_draft_uses_only_the_callers_categories(api, other_api):
    other_api.post("/api/categories", {"name": "Pets"})
    body = api.post("/api/coach/chat", {"message": "spent 100 on pets"}).get_json()
    assert body["expense"]["category"] == "Other" and "Pets" not in body["categories"]


def test_draft_can_be_confirmed_through_the_normal_expense_api(api):
    draft = api.post("/api/coach/chat", {"message": "paid 40 for chai"}).get_json()["expense"]
    res = api.post("/api/expenses", draft)
    assert res.status_code == 201 and res.get_json()["title"] == "Chai"
