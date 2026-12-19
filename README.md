# UniPocket

A simple finance tracker for college students: log expenses (by typing or by voice), set category budgets, track savings goals, and get weekly, monthly and yearly reports with tips to spend smarter.

**Live:** https://uni-pocket.vercel.app

## Features

- Expenses with auto-detected categories, edit, delete and undo
- Voice logging: tap the mic in the chat and say "I spent 250 on lunch", then confirm
- Category budgets, savings goals, and a rule-based money coach
- Reports (week, month, year) with spending guidance and a print-to-PDF view
- Light and dark themes, works on phones

## Stack

React 19 + Vite + Tailwind (`frontend/`), Flask on Vercel Python functions (`api/`), Postgres on Neon. No AI service or paid API is used.

## Run locally

```bash
pip install -r api/requirements.txt
echo "POSTGRES_URL=postgresql://user:pass@localhost:5432/unipocket" > api/.env   # git-ignored
python start_backend.py                      # API on :5000
cd frontend && npm install && npm run dev    # UI on :3000
```

On Vercel set `POSTGRES_URL` and `SECRET_KEY`.

## Tests

```bash
TEST_DATABASE_URL=postgresql://postgres:postgres@localhost:5432/unipocket_test python -m pytest tests -q
```

CI runs these and the frontend build on every push. `e2e/` holds Playwright browser suites (`flow.js`, `ext.js`, `voice.js`, `reports.js`), served by `e2e/server.py`.

## Roadmap

**Auto-logging UPI payments** (a website cannot read UPI or SMS, so this needs one of these):
1. Share a bank SMS or UPI notification to UniPocket and confirm the parsed entry (with duplicate protection).
2. A personal token so iPhone Shortcuts or Android Tasker can send each bank SMS automatically.
3. Android app that reads bank SMS in the background (needs Google Play approval).

**Later:** import bank or UPI statements, weekly summary reminders, Hinglish voice parsing, income tracking and savings rate.

Sign-up accepts `@mitwpu.edu.in` addresses only.
