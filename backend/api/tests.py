"""Run with:  python manage.py test      These prove the money-safety rules."""
from datetime import timedelta
from decimal import Decimal

from django.db.models import Sum
from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from . import services
from .models import Account, LedgerEntry, ReversalRequest, Transaction, User

D = Decimal


def make_customer(username, balance="0"):
    user, acct = services.register_user(username=username, email=f"{username}@t.com", password="Str0ng!Pass99",
                                        first_name=username.title(), last_name="Test", pin="1234")
    if D(balance) > 0:
        services.deposit(actor=user, account=acct, amount=balance, idempotency_key=f"seed-{username}-001")
        acct.refresh_from_db()
    return user, acct


def make_admin():
    return services.register_user(username="boss", email="boss@t.com", password="Str0ng!Pass99", role=User.Role.ADMIN)[0]


class TransferSafety(TestCase):
    def setUp(self):
        self.a_user, self.a = make_customer("alice", "1000")
        self.b_user, self.b = make_customer("bob", "0")

    def send(self, amount="300", key="key-00000001", pin="1234", actor=None, sender=None, to=None):
        return services.transfer(actor=actor or self.a_user, sender=sender or self.a,
                                 receiver_account_number=(to or self.b).account_number, amount=amount,
                                 idempotency_key=key, pin=pin)

    def balances(self):
        self.a.refresh_from_db(); self.b.refresh_from_db()
        return self.a.balance, self.b.balance

    def test_transfer_moves_both_sides_and_writes_ledger(self):
        tx = self.send()
        self.assertEqual(tx.status, "COMPLETED")
        self.assertEqual(self.balances(), (D("700"), D("300")))
        self.assertEqual(LedgerEntry.objects.filter(transaction=tx).count(), 2)

    def test_same_key_never_sends_twice(self):
        first = self.send(key="same-key-0001")
        again = self.send(key="same-key-0001")  # client retried after a lost response
        self.assertEqual(first.pk, again.pk)
        self.assertEqual(self.balances(), (D("700"), D("300")))
        self.assertEqual(Transaction.objects.filter(type="TRANSFER").count(), 1)

    def test_same_key_different_request_is_rejected(self):
        self.send(amount="100", key="same-key-0002")
        with self.assertRaises(services.DuplicateRequest):
            self.send(amount="999", key="same-key-0002")

    def test_insufficient_funds_fails_and_moves_nothing(self):
        tx = self.send(amount="5000", key="key-too-much1")
        self.assertEqual(tx.status, "FAILED")
        self.assertIn("Insufficient", tx.failure_reason)
        self.assertEqual(self.balances(), (D("1000"), D("0")))
        self.assertEqual(LedgerEntry.objects.filter(transaction=tx).count(), 0)

    def test_frozen_receiver_rolls_back_the_debit(self):
        self.b.status = Account.Status.FROZEN
        self.b.save()
        with self.assertRaises(services.AccountInactive):  # blocked at lookup
            self.send(key="key-frozen-01")
        self.b.status = Account.Status.ACTIVE
        self.b.save()
        tx = self.send(key="key-frozen-02")
        self.b.status = Account.Status.FROZEN
        self.b.save()
        # receiver frozen AFTER the PENDING row exists: whole block must roll back, sender keeps money
        pending = Transaction.objects.create(type="TRANSFER", amount=D("50"), sender=self.a, receiver=self.b,
                                             initiated_by=self.a_user, idempotency_key="key-frozen-03")
        before = self.balances()
        done = services.process_transaction(pending.pk)
        self.assertEqual(done.status, "FAILED")
        self.assertEqual(self.balances(), before)

    def test_wrong_pin_locks_after_three_tries(self):
        for _ in range(2):
            with self.assertRaises(services.InvalidPin):
                self.send(pin="0000", key=f"k-{_}-pin00001")
        with self.assertRaises(services.PinLocked):
            self.send(pin="0000", key="k-3-pin00001")
        with self.assertRaises(services.PinLocked):  # even the right PIN is refused while locked
            self.send(pin="1234", key="k-4-pin00001")

    def test_cannot_send_to_self(self):
        with self.assertRaises(services.InvalidAmount):
            self.send(to=self.a)

    def test_stale_pending_is_failed_and_no_money_moved(self):
        pending = Transaction.objects.create(type="TRANSFER", amount=D("100"), sender=self.a, receiver=self.b,
                                             initiated_by=self.a_user, idempotency_key="stale-key-0001")
        Transaction.objects.filter(pk=pending.pk).update(created_at=timezone.now() - timedelta(minutes=10))
        self.assertEqual(services.expire_stale_pending(), 1)
        pending.refresh_from_db()
        self.assertEqual(pending.status, "FAILED")
        self.assertEqual(self.balances(), (D("1000"), D("0")))

    def test_ledger_always_matches_balance(self):
        self.send(amount="250", key="led-key-00001")
        self.send(amount="100", key="led-key-00002")
        for acct in (self.a, self.b):
            acct.refresh_from_db()
            credit = LedgerEntry.objects.filter(account=acct, direction="CREDIT").aggregate(t=Sum("amount"))["t"] or 0
            debit = LedgerEntry.objects.filter(account=acct, direction="DEBIT").aggregate(t=Sum("amount"))["t"] or 0
            self.assertEqual(credit - debit, acct.balance)


class Reversals(TestCase):
    def setUp(self):
        self.admin = make_admin()
        self.a_user, self.a = make_customer("alice", "1000")
        self.b_user, self.b = make_customer("bob", "0")
        self.tx = services.transfer(actor=self.a_user, sender=self.a, receiver_account_number=self.b.account_number,
                                    amount="400", idempotency_key="rev-key-00001", pin="1234")

    def test_full_reversal_flow(self):
        rr = services.request_reversal(user=self.a_user, tx_slug=self.tx.slug, reason="Wrong account")
        rr, rev = services.approve_reversal(admin=self.admin, reversal=rr)
        self.assertEqual(rev.status, "COMPLETED")
        self.a.refresh_from_db(); self.b.refresh_from_db(); self.tx.refresh_from_db()
        self.assertEqual((self.a.balance, self.b.balance), (D("1000"), D("0")))
        self.assertEqual(self.tx.status, "REVERSED")
        self.assertEqual(rr.status, ReversalRequest.Status.APPROVED)

    def test_cannot_request_twice(self):
        services.request_reversal(user=self.a_user, tx_slug=self.tx.slug, reason="Wrong account")
        with self.assertRaises(services.ReversalNotAllowed):
            services.request_reversal(user=self.a_user, tx_slug=self.tx.slug, reason="Again please")

    def test_receiver_cannot_request_reversal(self):
        with self.assertRaises(services.TransactionNotFound):
            services.request_reversal(user=self.b_user, tx_slug=self.tx.slug, reason="Not mine")

    def test_reversal_fails_safely_if_receiver_already_spent_money(self):
        services.withdraw(actor=self.b_user, account=self.b, amount="400", idempotency_key="spent-key-0001", pin="1234")
        rr = services.request_reversal(user=self.a_user, tx_slug=self.tx.slug, reason="Wrong account")
        rr, rev = services.approve_reversal(admin=self.admin, reversal=rr)
        self.assertEqual(rev.status, "FAILED")
        self.assertEqual(rr.status, ReversalRequest.Status.PENDING)  # can be retried later
        self.a.refresh_from_db()
        self.assertEqual(self.a.balance, D("600"))


class ApiRules(TestCase):
    def setUp(self):
        self.a_user, self.a = make_customer("alice", "1000")
        self.b_user, self.b = make_customer("bob", "0")
        self.client = APIClient()

    def login(self, username):
        r = self.client.post("/api/v1/auth/login/", {"username": username, "password": "Str0ng!Pass99"}, format="json")
        self.assertEqual(r.status_code, 200)
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {r.data['access']}")

    def test_lookup_shows_receiver_name(self):
        self.login("alice")
        r = self.client.get(f"/api/v1/accounts/lookup/{self.b.account_number}/")
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.data["account_name"], "Bob Test")

    def test_unknown_account_lookup_is_404(self):
        self.login("alice")
        self.assertEqual(self.client.get("/api/v1/accounts/lookup/100000000000/").status_code, 404)

    def test_customer_cannot_use_admin_endpoints(self):
        self.login("alice")
        self.assertEqual(self.client.get("/api/v1/admin/users/").status_code, 403)

    def test_transfer_then_status_by_key(self):
        self.login("alice")
        body = {"receiver_account_number": self.b.account_number, "amount": "150.00", "pin": "1234", "idempotency_key": "api-key-000001"}
        r1 = self.client.post("/api/v1/transactions/transfer/", body, format="json")
        r2 = self.client.post("/api/v1/transactions/transfer/", body, format="json")  # retry
        self.assertEqual((r1.status_code, r2.status_code), (201, 201))
        self.assertEqual(r1.data["transaction"]["reference"], r2.data["transaction"]["reference"])
        s = self.client.get("/api/v1/transactions/by-key/api-key-000001/")
        self.assertEqual(s.data["status"], "COMPLETED")
        self.b.refresh_from_db()
        self.assertEqual(self.b.balance, D("150"))

    def test_unknown_key_says_safe_to_retry(self):
        self.login("alice")
        r = self.client.get("/api/v1/transactions/by-key/never-used-key/")
        self.assertEqual((r.status_code, r.data["status"]), (404, "NOT_FOUND"))

    def test_customer_cannot_read_someone_elses_transaction_by_slug(self):
        tx = services.transfer(actor=self.a_user, sender=self.a, receiver_account_number=self.b.account_number,
                               amount="10", idempotency_key="priv-key-00001", pin="1234")
        carol, _ = make_customer("carol")
        self.login("carol")
        self.assertEqual(self.client.get(f"/api/v1/transactions/{tx.slug}/").status_code, 404)

    def test_failed_transfer_returns_422_with_reason(self):
        self.login("alice")
        r = self.client.post("/api/v1/transactions/transfer/", {"receiver_account_number": self.b.account_number, "amount": "9999.00", "pin": "1234", "idempotency_key": "api-key-000002"}, format="json")
        self.assertEqual(r.status_code, 422)
        self.assertIn("Insufficient", r.data["detail"])
