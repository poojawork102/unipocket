# UniPocket

Personal finance tracker for MIT-WPU students: expenses, category budgets, savings goals and a rule-based spending coach.

- **Frontend:** React (Create React App) in `frontend/`
- **API:** Flask on Vercel Python functions in `api/` (entry `api/index.py`, code in `api/_lib/`)
- **Database:** Postgres (Neon via the Vercel Marketplace). Schema is created and upgraded by versioned migrations (`schema_migrations`) on first request, guarded by an advisory lock.

## Environment variables

| Name | Required | Purpose |
|---|---|---|
| `POSTGRES_URL` (or `DATABASE_URL`) | yes | Database connection |
| `SECRET_KEY` | yes on Vercel | Signs session and reset tokens |
| `SMTP_EMAIL`, `SMTP_PASSWORD` | for forgot-password | Sends reset codes (Gmail SMTP by default) |

## Local development

```bash
pip install -r api/requirements.txt
echo "POSTGRES_URL=postgresql://user:pass@localhost:5432/unipocket" > api/.env   # git-ignored
python start_backend.py            # API on :5000
cd frontend && npm install && npm start   # UI on :3000, proxies /api
```

## Tests and CI

```bash
TEST_DATABASE_URL=postgresql://postgres:postgres@localhost:5432/unipocket_test python -m pytest tests -q
```

GitHub Actions (`.github/workflows/ci.yml`) runs the pytest suite against Postgres and builds the frontend with `CI=true` on every push.
`e2e/flow.js` is a Playwright walkthrough of the whole UI (see `e2e/server.py`).

## API (all JSON, `Authorization: Bearer <token>` except auth routes)

- `POST /api/auth/register | login | forgot-password | verify-code | reset-password`
- `GET/PATCH /api/me`, `POST /api/me/password`, `PUT /api/me/setup`
- `GET/POST /api/categories`, `PATCH/DELETE /api/categories/<id>` (deleting moves expenses to "Other")
- `GET/POST /api/expenses`, `PATCH/DELETE /api/expenses/<id>`
- `GET/PUT /api/budgets`, `DELETE /api/budgets/<id>`
- `GET/POST /api/savings`, `PATCH/DELETE /api/savings/<id>`, `POST /api/savings/<id>/deposit | withdraw`
- `GET /api/coach/tip`, `POST /api/coach/chat`
- `GET /api/health`

Sign-up only accepts `yourname@mitwpu.edu.in` addresses.
