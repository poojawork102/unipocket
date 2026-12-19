import pytest

EXPENSE = {"title": "Canteen lunch", "amount": 120.5, "category": "Food", "date": "2026-03-10"}


def add_expense(api, **overrides):
    res = api.post("/api/expenses", json={**EXPENSE, **overrides})
    assert res.status_code == 201, res.get_json()
    return res.get_json()


class TestExpenses:
    def test_create_list_update_delete(self, api):
        created = add_expense(api)
        assert created == {"id": created["id"], "title": "Canteen lunch", "amount": 120.5,
                           "category": "Food", "date": "2026-03-10"}
        add_expense(api, title="Metro", amount=40, category="travel", date="2026-04-01")

        assert len(api.get("/api/expenses").get_json()) == 2
        march = api.get("/api/expenses?month=2026-03").get_json()
        assert [e["title"] for e in march] == ["Canteen lunch"]
        assert api.get("/api/expenses?month=2026-13").status_code == 400

        res = api.patch(f"/api/expenses/{created['id']}", json={"amount": "99.99", "category": "Other"})
        assert res.status_code == 200
        assert res.get_json()["amount"] == 99.99 and res.get_json()["category"] == "Other"

        assert api.delete(f"/api/expenses/{created['id']}").status_code == 200
        assert api.delete(f"/api/expenses/{created['id']}").status_code == 404

    def test_category_is_matched_case_insensitively(self, api):
        assert add_expense(api, category="FOOD")["category"] == "Food"

    @pytest.mark.parametrize("field,value", [
        ("amount", 0), ("amount", -5), ("amount", "abc"), ("amount", 10.555), ("amount", 2000000), ("amount", None),
        ("amount", True), ("title", ""), ("title", "x" * 101), ("date", "2026-02-30"), ("date", "10/03/2026"),
        ("date", "2999-01-01"), ("date", "1999-12-31"), ("category", "Nonexistent"), ("category", ""),
    ])
    def test_rejects_invalid_input(self, api, field, value):
        res = api.post("/api/expenses", json={**EXPENSE, field: value})
        assert res.status_code == 400
        assert res.get_json()["field"] == field

    def test_users_cannot_touch_each_others_expenses(self, api, other_api):
        mine = add_expense(api)
        assert other_api.get("/api/expenses").get_json() == []
        assert other_api.patch(f"/api/expenses/{mine['id']}", json={"amount": 1}).status_code == 404
        assert other_api.delete(f"/api/expenses/{mine['id']}").status_code == 404
        assert len(api.get("/api/expenses").get_json()) == 1


class TestCategories:
    def test_add_rename_delete(self, api):
        res = api.post("/api/categories", json={"name": "Hostel Rent"})
        assert res.status_code == 201
        rent = res.get_json()
        assert api.post("/api/categories", json={"name": "hostel rent"}).status_code == 409
        assert api.post("/api/categories", json={"name": ""}).status_code == 400

        add_expense(api, category="Hostel Rent", amount=5000)
        api.put("/api/budgets", json={"category": "Hostel Rent", "amount_limit": 6000})

        res = api.patch(f"/api/categories/{rent['id']}", json={"name": "Rent"})
        assert res.status_code == 200
        assert api.get("/api/expenses").get_json()[0]["category"] == "Rent"
        assert api.get("/api/budgets").get_json()[0]["category"] == "Rent"

        res = api.delete(f"/api/categories/{rent['id']}")
        assert res.status_code == 200
        assert "1 expense moved to 'Other'" in res.get_json()["message"]
        assert api.get("/api/expenses").get_json()[0]["category"] == "Other"
        assert api.get("/api/budgets").get_json() == []

    def test_expense_counts(self, api):
        add_expense(api)
        add_expense(api)
        food = next(c for c in api.get("/api/categories").get_json() if c["name"] == "Food")
        assert food["expense_count"] == 2

    def test_rename_to_existing_name_conflicts(self, api):
        food = next(c for c in api.get("/api/categories").get_json() if c["name"] == "Food")
        assert api.patch(f"/api/categories/{food['id']}", json={"name": "travel"}).status_code == 409

    def test_fallback_category_is_protected(self, api):
        other = next(c for c in api.get("/api/categories").get_json() if c["name"] == "Other")
        assert api.delete(f"/api/categories/{other['id']}").status_code == 400
        assert api.patch(f"/api/categories/{other['id']}", json={"name": "Misc"}).status_code == 400

    def test_default_categories_can_be_removed(self, api):
        books = next(c for c in api.get("/api/categories").get_json() if c["name"] == "Books")
        assert api.delete(f"/api/categories/{books['id']}").status_code == 200
        assert "Books" not in [c["name"] for c in api.get("/api/categories").get_json()]

    def test_isolation(self, api, other_api):
        mine = api.post("/api/categories", json={"name": "Gym"}).get_json()
        assert "Gym" not in [c["name"] for c in other_api.get("/api/categories").get_json()]
        assert other_api.delete(f"/api/categories/{mine['id']}").status_code == 404
        assert other_api.post("/api/expenses", json={**EXPENSE, "category": "Gym"}).status_code == 400


class TestBudgets:
    def test_upsert_and_delete(self, api):
        res = api.put("/api/budgets", json={"category": "Food", "amount_limit": 3000})
        assert res.status_code == 200
        api.put("/api/budgets", json={"category": "food", "amount_limit": 2500})
        budgets = api.get("/api/budgets").get_json()
        assert budgets == [{"id": budgets[0]["id"], "category": "Food", "amount_limit": 2500.0}]
        assert api.delete(f"/api/budgets/{budgets[0]['id']}").status_code == 200
        assert api.get("/api/budgets").get_json() == []

    @pytest.mark.parametrize("payload", [{"category": "Food", "amount_limit": 0},
                                         {"category": "Food"}, {"category": "Ghost", "amount_limit": 100}])
    def test_validation(self, api, payload):
        assert api.put("/api/budgets", json=payload).status_code == 400

    def test_isolation(self, api, other_api):
        api.put("/api/budgets", json={"category": "Food", "amount_limit": 3000})
        budget_id = api.get("/api/budgets").get_json()[0]["id"]
        assert other_api.get("/api/budgets").get_json() == []
        assert other_api.delete(f"/api/budgets/{budget_id}").status_code == 404


class TestSavings:
    def test_goal_lifecycle(self, api):
        res = api.post("/api/savings", json={"goal_name": "Laptop", "target_amount": 50000})
        assert res.status_code == 201
        goal = res.get_json()
        assert goal["current_saved"] == 0

        res = api.post(f"/api/savings/{goal['id']}/deposit", json={"amount": 20000})
        assert res.get_json()["current_saved"] == 20000
        res = api.post(f"/api/savings/{goal['id']}/deposit", json={"amount": 40000})
        assert res.status_code == 400 and "30,000.00 left" in res.get_json()["error"]
        res = api.post(f"/api/savings/{goal['id']}/withdraw", json={"amount": 25000})
        assert res.status_code == 400
        res = api.post(f"/api/savings/{goal['id']}/withdraw", json={"amount": 5000})
        assert res.get_json()["current_saved"] == 15000

        assert api.patch(f"/api/savings/{goal['id']}", json={"target_amount": 10000}).status_code == 400
        res = api.patch(f"/api/savings/{goal['id']}", json={"goal_name": "MacBook", "target_amount": 15000})
        assert res.get_json()["goal_name"] == "MacBook"
        res = api.post(f"/api/savings/{goal['id']}/deposit", json={"amount": 1})
        assert res.status_code == 400 and "already complete" in res.get_json()["error"]

        assert api.delete(f"/api/savings/{goal['id']}").status_code == 200
        assert api.get("/api/savings").get_json() == []

    @pytest.mark.parametrize("payload", [{"goal_name": "", "target_amount": 100},
                                         {"goal_name": "Trip", "target_amount": -1}])
    def test_validation(self, api, payload):
        assert api.post("/api/savings", json=payload).status_code == 400

    def test_isolation(self, api, other_api):
        goal = api.post("/api/savings", json={"goal_name": "Trip", "target_amount": 1000}).get_json()
        assert other_api.post(f"/api/savings/{goal['id']}/deposit", json={"amount": 10}).status_code == 404
        assert other_api.delete(f"/api/savings/{goal['id']}").status_code == 404


class TestCoach:
    def _this_month(self):
        from datetime import datetime, timedelta, timezone
        return datetime.now(timezone(timedelta(hours=5, minutes=30))).strftime("%Y-%m-%d")

    def test_tip_reflects_budget_state(self, api):
        assert "No expenses" in api.get("/api/coach/tip").get_json()["tip"]
        api.put("/api/budgets", json={"category": "Food", "amount_limit": 100})
        add_expense(api, amount=150, date=self._this_month())
        assert "over budget in Food" in api.get("/api/coach/tip").get_json()["tip"]

    def test_chat_answers_spending_question(self, api):
        api.put("/api/budgets", json={"category": "Food", "amount_limit": 1000})
        add_expense(api, amount=300, date=self._this_month())
        reply = api.post("/api/coach/chat", json={"message": "Can I spend ₹500 on food?"}).get_json()["reply"]
        assert "₹500 fits" in reply and "₹200 left in Food" in reply
        reply = api.post("/api/coach/chat", json={"message": "can i spend rs 800 on food"}).get_json()["reply"]
        assert "over your cap" in reply
        reply = api.post("/api/coach/chat", json={"message": "how are my budgets"}).get_json()["reply"]
        assert "Food: ₹300 of ₹1,000" in reply
        assert api.post("/api/coach/chat", json={"message": ""}).status_code == 400


def test_unknown_endpoint_returns_json(client):
    res = client.get("/api/nope")
    assert res.status_code == 404 and res.get_json()["error"] == "Endpoint not found"
