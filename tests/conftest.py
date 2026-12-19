import os
import sys

import psycopg2
import pytest

TEST_DB = os.getenv("TEST_DATABASE_URL", "postgresql://postgres:postgres@localhost:5432/unipocket_test")
os.environ["POSTGRES_URL"] = TEST_DB
os.environ.setdefault("SECRET_KEY", "test-secret")
os.environ["SMTP_EMAIL"] = "noreply@example.com"
os.environ["SMTP_PASSWORD"] = "test"
os.environ.pop("VERCEL", None)

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "api"))

from _lib import db, emailer, security  # noqa: E402
from _lib.app import create_app  # noqa: E402

PASSWORD = "Password123"


def reset_database():
    conn = psycopg2.connect(TEST_DB)
    conn.autocommit = True
    with conn.cursor() as cur:
        cur.execute("DROP SCHEMA public CASCADE; CREATE SCHEMA public;")
    conn.close()
    db._schema_ready = False


@pytest.fixture
def app():
    reset_database()
    security.limiter.reset()
    return create_app()


@pytest.fixture
def client(app):
    return app.test_client()


@pytest.fixture
def sent_codes(monkeypatch):
    sent = []
    monkeypatch.setattr(emailer, "send_reset_code", lambda to, name, code: sent.append((to, code)))
    return sent


class Api:
    """Thin helper around the Flask test client that remembers a bearer token."""

    def __init__(self, client, token=None):
        self.client = client
        self.token = token

    def _headers(self):
        return {"Authorization": f"Bearer {self.token}"} if self.token else {}

    def get(self, path, **kw):
        return self.client.get(path, headers=self._headers(), **kw)

    def post(self, path, json=None):
        return self.client.post(path, json=json, headers=self._headers())

    def put(self, path, json=None):
        return self.client.put(path, json=json, headers=self._headers())

    def patch(self, path, json=None):
        return self.client.patch(path, json=json, headers=self._headers())

    def delete(self, path):
        return self.client.delete(path, headers=self._headers())


def register(client, student_id="1032230001", email="riya.sharma@mitwpu.edu.in", name="Riya Sharma", **extra):
    payload = {"student_id": student_id, "email": email, "name": name, "password": PASSWORD, **extra}
    return client.post("/api/auth/register", json=payload)


def login(client, email="riya.sharma@mitwpu.edu.in", password=PASSWORD):
    return client.post("/api/auth/login", json={"email": email, "password": password})


@pytest.fixture
def api(client):
    assert register(client).status_code == 201
    res = login(client)
    return Api(client, res.get_json()["token"])


@pytest.fixture
def other_api(client):
    assert register(client, student_id="1032230002", email="arjun.mehta@mitwpu.edu.in", name="Arjun Mehta").status_code == 201
    return Api(client, login(client, "arjun.mehta@mitwpu.edu.in").get_json()["token"])
