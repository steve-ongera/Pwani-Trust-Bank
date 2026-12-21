# Pwani Trust: how the backend keeps money safe

## 1. Install

```bash
pip install django djangorestframework djangorestframework-simplejwt django-cors-headers psycopg[binary]
django-admin startproject bank_project .
python manage.py startapp api      # then replace models/serializers/views/services/urls with these files
```

Use **PostgreSQL** for real testing. SQLite ignores `select_for_update()` row locks, so you cannot see the concurrency safety working there.

## 2. settings.py

```python
from datetime import timedelta

INSTALLED_APPS += [
    "rest_framework", "rest_framework_simplejwt",
    "rest_framework_simplejwt.token_blacklist", "corsheaders", "api",
]
MIDDLEWARE.insert(0, "corsheaders.middleware.CorsMiddleware")

AUTH_USER_MODEL = "api.User"          # set BEFORE the first migration
CORS_ALLOWED_ORIGINS = ["http://localhost:5173"]   # Vite dev server
BANK_ALLOW_SELF_DEPOSIT = True        # learning mode; real banks: False

REST_FRAMEWORK = {
    "DEFAULT_AUTHENTICATION_CLASSES": ["rest_framework_simplejwt.authentication.JWTAuthentication"],
    "DEFAULT_PERMISSION_CLASSES": ["rest_framework.permissions.IsAuthenticated"],
    "DEFAULT_PAGINATION_CLASS": "rest_framework.pagination.PageNumberPagination",
    "PAGE_SIZE": 20,
    "DEFAULT_THROTTLE_RATES": {"login": "10/min", "lookup": "30/min", "money": "20/min"},
}
SIMPLE_JWT = {
    "ACCESS_TOKEN_LIFETIME": timedelta(minutes=15),
    "REFRESH_TOKEN_LIFETIME": timedelta(days=1),
    "ROTATE_REFRESH_TOKENS": True,
    "BLACKLIST_AFTER_ROTATION": True,
}
```

Root `urls.py`: `path("api/v1/", include("api.urls"))`

```bash
python manage.py makemigrations api
python manage.py migrate
python manage.py shell -c "from api import services; services.register_user(username='admin', email='admin@bank.test', password='ChangeMe!234', first_name='Bank', last_name='Admin', role='ADMIN')"
```

Reconciliation job (cron, every minute): `python manage.py shell -c "from api import services; services.expire_stale_pending()"`

## 3. Transaction status lifecycle (M-Pesa style)

```
PENDING --(debit + credit + ledger, one DB commit)--> COMPLETED --(approved reversal)--> REVERSED
   |
   +--(insufficient funds / frozen / timeout)--------> FAILED   (no money ever moved)
```

| Failure scenario | What happens |
|---|---|
| Wi-Fi drops before the request reaches the server | No record exists. `GET /transactions/by-key/<key>/` returns 404 "NOT_FOUND", so it is safe to retry with the **same key**. |
| Server processes it but the response is lost | Transaction is COMPLETED. The client asks by key, or retries the same key and gets the original result. No second transfer. |
| User double-taps "Send" | Same idempotency key, so the DB unique constraint allows only one row. |
| Server crashes mid-transfer | The DB transaction rolls back. Sender is not debited, and the row stays PENDING. The reconciliation job marks it FAILED. |
| Receiver account frozen | The whole atomic block rolls back and the tx is FAILED. The sender keeps their money. |
| A->B and B->A at the same instant | Accounts are locked in `pk` order, so there is no deadlock. |

## 4. Client rule for the React app (`src/services/api.js`)

1. When the Send form opens, create `const key = crypto.randomUUID()`.
2. POST the transfer with that key. On a network error or a 202, **poll `GET /transactions/by-key/<key>/`** and show "Processing...". Never create a new key for the same attempt.
3. Only a **new** form submission gets a **new** key.

## 5. Why admin cannot "edit" a balance or delete a completed transaction

A bank's ledger is append-only. Admin CRUD covers users, accounts (status), notifications, and failed transactions. Money changes only via deposit, withdraw, or reversal, so every shilling has a ledger entry. Deleting a user with history deactivates them instead.

## 6. Quick test (curl)

```bash
curl -X POST localhost:8000/api/v1/auth/register/ -H 'Content-Type: application/json' \
  -d '{"username":"jane","email":"jane@x.com","password":"Str0ng!Pass99","first_name":"Jane","last_name":"Wanjiru","pin":"1234"}'

curl localhost:8000/api/v1/accounts/lookup/<12-digit-number>/ -H "Authorization: Bearer <access>"

curl -X POST localhost:8000/api/v1/transactions/transfer/ -H "Authorization: Bearer <access>" \
  -H 'Content-Type: application/json' \
  -d '{"receiver_account_number":"<12 digits>","amount":"500.00","pin":"1234","idempotency_key":"7b1c2e0a-test-0001"}'
# run the SAME command again: you get the SAME receipt, and the balance is not deducted twice.
```

## 7. Production upgrades to study next

Django Channels/WebSockets for real notifications, Celery beat for reconciliation, an audit log for admin actions, fee and tariff tables, OTP on login, and a double-entry general ledger with a bank-cash account.
