"""The production database already holds data in the old schema. Migrations must keep it intact."""
import psycopg2
from werkzeug.security import generate_password_hash

from conftest import TEST_DB, Api, reset_database

LEGACY_SCHEMA = """
CREATE TABLE users (student_id VARCHAR(50) PRIMARY KEY, name VARCHAR(100) NOT NULL,
    email VARCHAR(100) NOT NULL UNIQUE, password VARCHAR(255) NOT NULL, contact_number VARCHAR(20) DEFAULT '');
CREATE TABLE categories (id SERIAL PRIMARY KEY, student_id VARCHAR(50) REFERENCES users(student_id) ON DELETE CASCADE,
    name VARCHAR(50) NOT NULL, UNIQUE(student_id, name));
CREATE TABLE expenses (id SERIAL PRIMARY KEY, student_id VARCHAR(50) NOT NULL REFERENCES users(student_id) ON DELETE CASCADE,
    title VARCHAR(100) NOT NULL, amount DECIMAL(10, 2) NOT NULL, category VARCHAR(50) NOT NULL, date DATE NOT NULL);
CREATE TABLE budgets (id SERIAL PRIMARY KEY, student_id VARCHAR(50) NOT NULL REFERENCES users(student_id) ON DELETE CASCADE,
    category VARCHAR(50) NOT NULL, amount_limit DECIMAL(10, 2) NOT NULL, UNIQUE(student_id, category));
CREATE TABLE savings_goals (id SERIAL PRIMARY KEY, student_id VARCHAR(50) NOT NULL REFERENCES users(student_id) ON DELETE CASCADE,
    goal_name VARCHAR(100) NOT NULL, target_amount DECIMAL(10, 2) NOT NULL, current_saved DECIMAL(10, 2) DEFAULT 0.00);
CREATE TABLE otp_codes (id SERIAL PRIMARY KEY, email VARCHAR(100) NOT NULL, otp VARCHAR(6) NOT NULL,
    expires_at TIMESTAMP NOT NULL, used BOOLEAN DEFAULT FALSE);
"""


def test_legacy_data_survives_migration():
    reset_database()
    conn = psycopg2.connect(TEST_DB)
    with conn, conn.cursor() as cur:
        cur.execute(LEGACY_SCHEMA)
        pw = generate_password_hash("oldpass")
        cur.execute("INSERT INTO users VALUES ('stu1', 'Old User', 'Old.User@mitwpu.edu.in', %s, '')", (pw,))
        cur.execute("INSERT INTO users VALUES ('stu2', 'New User', 'new.user@mitwpu.edu.in', %s, '')", (pw,))
        cur.execute("INSERT INTO categories (student_id, name) VALUES ('stu1', 'Gym')")
        cur.execute("INSERT INTO expenses (student_id, title, amount, category, date) "
                    "VALUES ('stu1', 'Protein', 900, 'Supplements', '2026-01-02')")
        cur.execute("INSERT INTO budgets (student_id, category, amount_limit) VALUES ('stu1', 'Food', 2000)")
    conn.close()

    from _lib.app import create_app
    client = create_app().test_client()

    # Old passwords keep working and the login email is now case-insensitive.
    res = client.post("/api/auth/login", json={"email": "old.user@mitwpu.edu.in", "password": "oldpass"})
    assert res.status_code == 200
    old = res.get_json()
    assert old["user"]["setup_completed"] is True  # existing user is not forced through setup

    api = Api(client, old["token"])
    names = {c["name"] for c in api.get("/api/categories").get_json()}
    assert names == {"Food", "Travel", "Books", "Entertainment", "Other", "Gym", "Supplements"}
    assert api.get("/api/expenses").get_json()[0]["amount"] == 900.0

    res = client.post("/api/auth/login", json={"email": "new.user@mitwpu.edu.in", "password": "oldpass"})
    assert res.get_json()["user"]["setup_completed"] is False


def test_migrations_are_idempotent():
    reset_database()
    from _lib import db
    db.ensure_schema()
    db._schema_ready = False
    db.ensure_schema()
    conn = psycopg2.connect(TEST_DB)
    with conn.cursor() as cur:
        cur.execute("SELECT COUNT(*) FROM schema_migrations")
        assert cur.fetchone()[0] == len(db.MIGRATIONS)
    conn.close()
