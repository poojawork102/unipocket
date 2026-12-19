import pytest

from conftest import PASSWORD, Api, login, register


def test_health(client):
    res = client.get("/api/health")
    assert res.status_code == 200
    assert res.get_json() == {"status": "ok", "database": "ok"}


def test_register_then_login(client):
    res = register(client, contact_number="+91 98765 43210")
    assert res.status_code == 201
    assert res.get_json()["email"] == "riya.sharma@mitwpu.edu.in"

    res = login(client)
    assert res.status_code == 200
    body = res.get_json()
    assert body["token"]
    assert body["user"] == {
        "student_id": "1032230001", "name": "Riya Sharma", "email": "riya.sharma@mitwpu.edu.in",
        "contact_number": "+919876543210", "setup_completed": False,
    }


def test_register_seeds_default_categories(api):
    names = [c["name"] for c in api.get("/api/categories").get_json()]
    assert names == ["Food", "Travel", "Books", "Entertainment", "Other"]


@pytest.mark.parametrize("email", [
    "riya@gmail.com", "riya@mitwpu.edu", "riya@student.mitwpu.edu.in", "riya sharma@mitwpu.edu.in",
    "@mitwpu.edu.in", "riya..sharma@mitwpu.edu.in", ".riya@mitwpu.edu.in", "",
])
def test_register_rejects_bad_email(client, email):
    res = register(client, email=email)
    assert res.status_code == 400
    assert res.get_json()["field"] == "email"


@pytest.mark.parametrize("email", ["Riya.Sharma@MITWPU.edu.in", "  riya.sharma@mitwpu.edu.in ", "1032230001@mitwpu.edu.in"])
def test_register_accepts_and_normalises_email(client, email):
    res = register(client, email=email)
    assert res.status_code == 201
    assert res.get_json()["email"] == email.strip().lower()


@pytest.mark.parametrize("password,reason", [("short1", "8-128"), ("allletters", "letter and one number"),
                                             ("12345678", "letter and one number")])
def test_register_rejects_weak_password(client, password, reason):
    res = client.post("/api/auth/register", json={
        "student_id": "1032230001", "email": "riya@mitwpu.edu.in", "name": "Riya", "password": password})
    assert res.status_code == 400
    assert reason in res.get_json()["error"]


@pytest.mark.parametrize("field,value", [("student_id", "a"), ("student_id", "has space"), ("name", "R"),
                                         ("contact_number", "12345"), ("contact_number", "phone")])
def test_register_rejects_bad_fields(client, field, value):
    res = register(client, **{field: value})
    assert res.status_code == 400
    assert res.get_json()["field"] == field


def test_register_rejects_non_json(client):
    res = client.post("/api/auth/register", data="nope", content_type="text/plain")
    assert res.status_code == 400


def test_duplicate_email_and_student_id(client):
    assert register(client).status_code == 201
    res = register(client, student_id="999999", email="RIYA.SHARMA@mitwpu.edu.in")
    assert res.status_code == 409 and res.get_json()["field"] == "email"
    res = register(client, email="someone.else@mitwpu.edu.in")
    assert res.status_code == 409 and res.get_json()["field"] == "student_id"


def test_login_is_case_insensitive(client):
    register(client)
    assert login(client, email="RIYA.Sharma@mitwpu.edu.in").status_code == 200


def test_login_wrong_password_and_unknown_user(client):
    register(client)
    assert login(client, password="WrongPass1").status_code == 401
    res = login(client, email="nobody@mitwpu.edu.in")
    assert res.status_code == 401
    assert res.get_json()["error"] == "Incorrect email or password"


def test_login_rate_limited(client):
    register(client)
    codes = [login(client, password="WrongPass1").status_code for _ in range(11)]
    assert codes[:10] == [401] * 10
    assert codes[10] == 429


@pytest.mark.parametrize("header", [None, "Bearer", "Bearer garbage", "Basic abc"])
def test_protected_routes_need_valid_token(client, header):
    headers = {"Authorization": header} if header else {}
    for path in ["/api/me", "/api/expenses", "/api/budgets", "/api/savings", "/api/categories", "/api/coach/tip"]:
        assert client.get(path, headers=headers).status_code == 401, path


def test_old_student_id_query_param_is_ignored(client, api):
    # The legacy API trusted ?student_id=; it must not grant access any more.
    assert client.get("/api/expenses?student_id=1032230001").status_code == 401


def test_me_and_setup_flag(api):
    assert api.get("/api/me").get_json()["setup_completed"] is False
    res = api.put("/api/me/setup", json={"completed": True})
    assert res.status_code == 200 and res.get_json()["user"]["setup_completed"] is True
    assert api.get("/api/me").get_json()["setup_completed"] is True
    assert api.put("/api/me/setup", json={"completed": "yes"}).status_code == 400


def test_setup_flag_survives_transactions(api):
    """Regression: adding an expense used to push the user back into the setup wizard."""
    api.put("/api/me/setup", json={"completed": True})
    api.post("/api/expenses", json={"title": "Chai", "amount": 20, "category": "Food", "date": "2026-01-05"})
    assert api.get("/api/me").get_json()["setup_completed"] is True


def test_update_profile(api, other_api):
    res = api.patch("/api/me", json={"name": "Riya  S", "contact_number": "9876543210"})
    assert res.status_code == 200
    assert res.get_json()["user"]["name"] == "Riya S"
    assert api.patch("/api/me", json={"email": "riya@gmail.com"}).status_code == 400
    res = api.patch("/api/me", json={"email": "arjun.mehta@mitwpu.edu.in"})
    assert res.status_code == 409
    res = api.patch("/api/me", json={"email": "riya.new@mitwpu.edu.in"})
    assert res.status_code == 200 and res.get_json()["user"]["email"] == "riya.new@mitwpu.edu.in"
    assert api.patch("/api/me", json={}).status_code == 400


def test_change_password_signs_out_other_sessions(client, api):
    second = Api(client, login(client).get_json()["token"])
    res = api.post("/api/me/password", json={"current_password": "WrongPass1", "new_password": "NewPass456"})
    assert res.status_code == 400 and res.get_json()["field"] == "current_password"

    res = api.post("/api/me/password", json={"current_password": PASSWORD, "new_password": "NewPass456"})
    assert res.status_code == 200
    api.token = res.get_json()["token"]
    assert api.get("/api/me").status_code == 200
    assert second.get("/api/me").status_code == 401
    assert login(client).status_code == 401
    assert login(client, password="NewPass456").status_code == 200


class TestPasswordReset:
    def _request_code(self, client, sent_codes, email="riya.sharma@mitwpu.edu.in"):
        res = client.post("/api/auth/forgot-password", json={"email": email})
        assert res.status_code == 200
        return sent_codes[-1][1] if sent_codes else None

    def test_full_flow(self, client, sent_codes):
        register(client)
        old_session = Api(client, login(client).get_json()["token"])
        code = self._request_code(client, sent_codes)
        assert sent_codes[0][0] == "riya.sharma@mitwpu.edu.in" and len(code) == 6

        res = client.post("/api/auth/verify-code", json={"email": "riya.sharma@mitwpu.edu.in", "code": code})
        assert res.status_code == 200
        reset_token = res.get_json()["reset_token"]

        res = client.post("/api/auth/reset-password", json={"reset_token": reset_token, "new_password": "Fresh789x"})
        assert res.status_code == 200
        assert login(client, password="Fresh789x").status_code == 200
        assert login(client).status_code == 401
        assert old_session.get("/api/me").status_code == 401

        # The same reset token cannot be replayed.
        res = client.post("/api/auth/reset-password", json={"reset_token": reset_token, "new_password": "Again789x"})
        assert res.status_code == 401

    def test_unknown_email_gets_same_response(self, client, sent_codes):
        res = client.post("/api/auth/forgot-password", json={"email": "ghost@mitwpu.edu.in"})
        assert res.status_code == 200
        assert sent_codes == []

    def test_wrong_code_attempts_are_limited(self, client, sent_codes):
        register(client)
        code = self._request_code(client, sent_codes)
        wrong = "000000" if code != "000000" else "111111"
        messages = []
        for _ in range(5):
            res = client.post("/api/auth/verify-code", json={"email": "riya.sharma@mitwpu.edu.in", "code": wrong})
            assert res.status_code == 400
            messages.append(res.get_json()["error"])
        assert "4 attempts left" in messages[0]
        assert "Too many" in messages[-1]
        res = client.post("/api/auth/verify-code", json={"email": "riya.sharma@mitwpu.edu.in", "code": code})
        assert res.status_code == 400

    def test_new_code_invalidates_old_one(self, client, sent_codes):
        register(client)
        first = self._request_code(client, sent_codes)
        second = self._request_code(client, sent_codes)
        if first != second:
            res = client.post("/api/auth/verify-code", json={"email": "riya.sharma@mitwpu.edu.in", "code": first})
            assert res.status_code == 400
        res = client.post("/api/auth/verify-code", json={"email": "riya.sharma@mitwpu.edu.in", "code": second})
        assert res.status_code == 200

    def test_tampered_reset_token(self, client):
        res = client.post("/api/auth/reset-password", json={"reset_token": "abc.def", "new_password": "Fresh789x"})
        assert res.status_code == 401

    def test_email_not_configured(self, client, monkeypatch):
        from _lib import config
        monkeypatch.setattr(config, "SMTP_EMAIL", None)
        register(client)
        res = client.post("/api/auth/forgot-password", json={"email": "riya.sharma@mitwpu.edu.in"})
        assert res.status_code == 503
