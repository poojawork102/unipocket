from contextlib import contextmanager

import psycopg2
import psycopg2.extras

from . import config

_schema_ready = False


def connect():
    if not config.DATABASE_URL:
        raise RuntimeError("POSTGRES_URL is not configured")
    url = config.DATABASE_URL
    if url.startswith("postgres://"):
        url = "postgresql://" + url[len("postgres://"):]
    return psycopg2.connect(url, cursor_factory=psycopg2.extras.RealDictCursor, connect_timeout=10)


@contextmanager
def transaction():
    """Yield a cursor inside a transaction: commit on success, roll back on any error."""
    ensure_schema()
    conn = connect()
    try:
        with conn.cursor() as cur:
            yield cur
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


# Each migration runs exactly once, in order, recorded in schema_migrations.
# Never edit a migration that has shipped; append a new one instead.
MIGRATIONS = [
    (1, "base tables", """
        CREATE TABLE IF NOT EXISTS users (
            student_id VARCHAR(50) PRIMARY KEY,
            name VARCHAR(100) NOT NULL,
            email VARCHAR(100) NOT NULL UNIQUE,
            password VARCHAR(255) NOT NULL,
            contact_number VARCHAR(20) DEFAULT ''
        );
        CREATE TABLE IF NOT EXISTS categories (
            id SERIAL PRIMARY KEY,
            student_id VARCHAR(50) REFERENCES users(student_id) ON DELETE CASCADE,
            name VARCHAR(50) NOT NULL,
            UNIQUE (student_id, name)
        );
        CREATE TABLE IF NOT EXISTS expenses (
            id SERIAL PRIMARY KEY,
            student_id VARCHAR(50) NOT NULL REFERENCES users(student_id) ON DELETE CASCADE,
            title VARCHAR(100) NOT NULL,
            amount DECIMAL(10, 2) NOT NULL,
            category VARCHAR(50) NOT NULL,
            date DATE NOT NULL
        );
        CREATE TABLE IF NOT EXISTS budgets (
            id SERIAL PRIMARY KEY,
            student_id VARCHAR(50) NOT NULL REFERENCES users(student_id) ON DELETE CASCADE,
            category VARCHAR(50) NOT NULL,
            amount_limit DECIMAL(10, 2) NOT NULL,
            UNIQUE (student_id, category)
        );
        CREATE TABLE IF NOT EXISTS savings_goals (
            id SERIAL PRIMARY KEY,
            student_id VARCHAR(50) NOT NULL REFERENCES users(student_id) ON DELETE CASCADE,
            goal_name VARCHAR(100) NOT NULL,
            target_amount DECIMAL(10, 2) NOT NULL,
            current_saved DECIMAL(10, 2) DEFAULT 0.00
        );
        ALTER TABLE users ADD COLUMN IF NOT EXISTS contact_number VARCHAR(20) DEFAULT '';
    """),
    (2, "sessions, onboarding flag, normalised emails", """
        ALTER TABLE users ADD COLUMN IF NOT EXISTS setup_completed BOOLEAN NOT NULL DEFAULT FALSE;
        ALTER TABLE users ADD COLUMN IF NOT EXISTS token_version INTEGER NOT NULL DEFAULT 0;
        ALTER TABLE users ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT NOW();
        UPDATE users SET email = LOWER(TRIM(email));
        -- People who already used the app have finished onboarding.
        UPDATE users u SET setup_completed = TRUE
         WHERE EXISTS (SELECT 1 FROM expenses e WHERE e.student_id = u.student_id)
            OR EXISTS (SELECT 1 FROM budgets b WHERE b.student_id = u.student_id);
    """),
    (3, "per-user categories including defaults", """
        DELETE FROM categories WHERE student_id IS NULL;
        INSERT INTO categories (student_id, name)
        SELECT u.student_id, d.name
          FROM users u CROSS JOIN (VALUES ('Food'), ('Travel'), ('Books'), ('Entertainment'), ('Other')) AS d(name)
        ON CONFLICT (student_id, name) DO NOTHING;
        -- Keep every category already referenced by an expense or budget.
        INSERT INTO categories (student_id, name)
        SELECT DISTINCT student_id, category FROM expenses
        ON CONFLICT (student_id, name) DO NOTHING;
        INSERT INTO categories (student_id, name)
        SELECT DISTINCT student_id, category FROM budgets
        ON CONFLICT (student_id, name) DO NOTHING;
        ALTER TABLE categories ALTER COLUMN student_id SET NOT NULL;
        CREATE INDEX IF NOT EXISTS expenses_student_date_idx ON expenses (student_id, date DESC);
        ALTER TABLE expenses ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT NOW();
        ALTER TABLE savings_goals ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT NOW();
    """),
    (4, "password reset codes", """
        DROP TABLE IF EXISTS otp_codes;
        CREATE TABLE IF NOT EXISTS password_reset_codes (
            id SERIAL PRIMARY KEY,
            student_id VARCHAR(50) NOT NULL REFERENCES users(student_id) ON DELETE CASCADE,
            code_hash VARCHAR(255) NOT NULL,
            expires_at TIMESTAMPTZ NOT NULL,
            attempts INTEGER NOT NULL DEFAULT 0,
            consumed BOOLEAN NOT NULL DEFAULT FALSE,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        CREATE INDEX IF NOT EXISTS password_reset_codes_student_idx ON password_reset_codes (student_id, id DESC);
    """),
    (5, "remove password reset codes", """
        DROP TABLE IF EXISTS password_reset_codes;
    """),
    (6, "login failure tracking", """
        CREATE TABLE IF NOT EXISTS login_failures (
            id BIGSERIAL PRIMARY KEY,
            email VARCHAR(100) NOT NULL,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        CREATE INDEX IF NOT EXISTS login_failures_email_idx ON login_failures (email, created_at DESC);
    """),
]


def ensure_schema():
    global _schema_ready
    if _schema_ready:
        return
    conn = connect()
    try:
        with conn.cursor() as cur:
            # Serialise concurrent cold starts so only one instance migrates.
            cur.execute("SELECT pg_advisory_xact_lock(724519)")
            cur.execute("""CREATE TABLE IF NOT EXISTS schema_migrations (
                               version INTEGER PRIMARY KEY,
                               description TEXT NOT NULL,
                               applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW())""")
            cur.execute("SELECT version FROM schema_migrations")
            applied = {r["version"] for r in cur.fetchall()}
            for version, description, sql in MIGRATIONS:
                if version in applied:
                    continue
                cur.execute(sql)
                cur.execute("INSERT INTO schema_migrations (version, description) VALUES (%s, %s)",
                            (version, description))
                config.log.info("applied migration %s: %s", version, description)
        conn.commit()
        _schema_ready = True
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()
