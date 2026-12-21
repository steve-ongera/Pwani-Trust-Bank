# Pwani Trust Bank

A learning project that shows how a bank actually works: accounts, a double-entry style ledger,
transaction statuses (like M-Pesa), idempotent transfers, reversals, and an admin back office.

```
pwani-trust/
  backend/    Django + Django REST Framework + JWT      (API on :8000)
  frontend/   React + Vite, maroon theme, Bootstrap Icons (app on :5173)
```

## 1. Run the backend

```bash
cd backend
python -m venv .venv && source .venv/bin/activate     # Windows: .venv\Scripts\activate
pip install -r requirements.txt
python manage.py migrate
python manage.py seed_demo          # creates demo users (see below)
python manage.py runserver          # http://localhost:8000
```

Demo logins (created by `seed_demo`):

| Role     | Username | Password         | PIN  |
|----------|----------|------------------|------|
| Admin    | `admin`  | `Admin@12345`    | none |
| Customer | `amina`  | `Customer@12345` | 1234 |
| Customer | `juma`   | `Customer@12345` | 1234 |

Prove the money rules work: `python manage.py test` (20 tests: double-send, rollback, PIN lock, reversals, privacy).

## 2. Run the frontend

```bash
cd frontend
npm install
npm run dev                         # http://localhost:5173
```

The API address is in `frontend/.env` (`VITE_API_URL`).

## 3. Try these experiments

1. Log in as **amina**, open **Send money**, paste juma's account number (shown on his dashboard). His name appears before you send.
2. Send money, then open the transaction and use **Request reversal**. Log in as **admin** to approve it.
3. **Lost-connection test:** press Send, then immediately set DevTools > Network to *Offline*. The app says it is checking, never sends twice, and reports the final status when you go back online.
4. Log in as admin: freeze an account, deposit for a customer, broadcast an announcement. Watch the customer's bell update within 5 seconds.

## Where to read the code

| Topic | File |
|---|---|
| Tables, constraints, statuses | `backend/api/models.py` |
| **All banking rules, atomic transfers, idempotency, reversals** | `backend/api/services.py` |
| HTTP endpoints and permissions | `backend/api/views.py`, `urls.py` |
| Safe send with retry-by-key | `frontend/src/services/api.js` (`submitMoney`) |
| Role-based routes | `frontend/src/App.jsx` |
| More explanation and the status table | `backend/README_backend.md` |

## Settings you may want to change

- `BANK_ALLOW_SELF_DEPOSIT` in `backend/config/settings.py`: set to `False` so only admins can credit accounts.
- Daily limit, max amount, reversal window, PIN lock: constants at the top of `backend/api/services.py`.
- PostgreSQL: set `DB_ENGINE=postgres`, `DB_NAME`, `DB_USER`, `DB_PASSWORD`, `DB_HOST` and install `psycopg`. SQLite ignores row locks, so use PostgreSQL to study concurrency.
- Stuck transactions: run `python manage.py expire_pending` every minute (cron), or use the admin button.

## Production checklist (not done here on purpose)

HTTPS, a real `DJANGO_SECRET_KEY`, `DJANGO_DEBUG=0`, httpOnly-cookie tokens, OTP on login, an audit log of admin actions,
fees and tariffs, WebSockets (Django Channels) instead of polling, Celery beat for reconciliation, and a security review.
This is a teaching project and must not hold real money.
