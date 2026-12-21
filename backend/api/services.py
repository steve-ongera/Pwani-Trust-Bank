"""
api/services.py  - ALL banking rules live here. Views stay thin.

HOW A TRANSFER STAYS SAFE (read this twice, it is the heart of banking software)

  Step 1  RECORD   Insert Transaction(status=PENDING). No money has moved.
  Step 2  PROCESS  ONE database transaction (all-or-nothing):
                     lock both accounts -> check funds -> debit sender
                     -> credit receiver -> write ledger -> status=COMPLETED
  Step 3  RESPOND  Tell the client the final status.

  * Debit and credit are in the SAME atomic block, so "sender debited but receiver
    not credited" cannot exist. Either both happen or neither does.
  * Status flips to COMPLETED in that same commit. So:  PENDING in DB == money not moved.
  * If the internet dies before the client hears back, the client asks
    GET /transactions/by-key/<idempotency_key>/ and learns the truth, or simply
    re-sends the SAME request with the SAME key. We return the original result
    instead of sending again. No double sending.
  * If the server dies mid-way, the DB rolls back. The tx stays PENDING and
    `expire_stale_pending()` marks it FAILED later ("no money was moved").
  * Rows are locked in a fixed order (by id) so two opposite transfers
    (A->B and B->A at the same time) cannot deadlock.
"""
import logging
from datetime import timedelta
from decimal import Decimal, InvalidOperation

from django.conf import settings
from django.db import IntegrityError, transaction
from django.db.models import Count, Q, Sum
from django.utils import timezone

from .models import Account, LedgerEntry, Notification, ReversalRequest, Transaction, User

log = logging.getLogger(__name__)

MIN_AMOUNT = Decimal("1.00")
MAX_SINGLE_TX = Decimal("250000.00")
DAILY_LIMIT = Decimal("500000.00")
REVERSAL_WINDOW = timedelta(hours=24)
PENDING_TIMEOUT = timedelta(minutes=2)
PIN_MAX_ATTEMPTS = 3
PIN_LOCK_TIME = timedelta(minutes=30)

T = Transaction.Type
S = Transaction.Status


# --------------------------------------------------------------------------- #
# Errors (the views turn these into JSON responses)
# --------------------------------------------------------------------------- #
class BankingError(Exception):
    http_status = 400
    code = "banking_error"
    default_message = "Banking error."

    def __init__(self, message=None):
        self.message = message or self.default_message
        super().__init__(self.message)


class InvalidAmount(BankingError):
    code = "invalid_amount"
    default_message = "Invalid amount."


class AccountNotFound(BankingError):
    http_status = 404
    code = "account_not_found"
    default_message = "Account not found."


class TransactionNotFound(BankingError):
    http_status = 404
    code = "transaction_not_found"
    default_message = "Transaction not found."


class AccountInactive(BankingError):
    http_status = 403
    code = "account_inactive"
    default_message = "Account is not active."


class NotAllowed(BankingError):
    http_status = 403
    code = "not_allowed"
    default_message = "You are not allowed to do that."


class InvalidPin(BankingError):
    http_status = 403
    code = "invalid_pin"
    default_message = "Incorrect PIN."


class PinLocked(BankingError):
    http_status = 423
    code = "pin_locked"
    default_message = "PIN locked. Try again later."


class InsufficientFunds(BankingError):
    http_status = 422
    code = "insufficient_funds"
    default_message = "Insufficient funds."


class LimitExceeded(BankingError):
    http_status = 422
    code = "limit_exceeded"
    default_message = "Daily limit exceeded."


class DuplicateRequest(BankingError):
    http_status = 409
    code = "idempotency_conflict"
    default_message = "This idempotency key was already used for a different request."


class ReversalNotAllowed(BankingError):
    http_status = 422
    code = "reversal_not_allowed"
    default_message = "This transaction cannot be reversed."


# --------------------------------------------------------------------------- #
# Small helpers
# --------------------------------------------------------------------------- #
def _money(amount):
    try:
        value = Decimal(str(amount)).quantize(Decimal("0.01"))
    except (InvalidOperation, ValueError):
        raise InvalidAmount()
    if value < MIN_AMOUNT:
        raise InvalidAmount(f"Minimum amount is {_kes(MIN_AMOUNT)}.")
    if value > MAX_SINGLE_TX:
        raise InvalidAmount(f"Maximum per transaction is {_kes(MAX_SINGLE_TX)}.")
    return value


def _kes(value):
    return f"KES {Decimal(value):,.2f}"


def notify(user, title, message, kind=Notification.Kind.INFO, tx=None):
    return Notification.objects.create(user=user, title=title, message=message, kind=kind, transaction=tx)


def notify_admins(title, message):
    Notification.objects.bulk_create(
        [Notification(user=a, title=title, message=message, kind=Notification.Kind.ALERT)
         for a in User.objects.filter(role=User.Role.ADMIN, is_active=True)]
    )


# --------------------------------------------------------------------------- #
# Registration / accounts / PIN
# --------------------------------------------------------------------------- #
@transaction.atomic
def register_user(*, username, email, password, first_name="", last_name="", phone="",
                  pin=None, role=User.Role.CUSTOMER, is_active=True):
    """Creates the user and (for customers) their bank account in one go."""
    user = User.objects.create_user(
        username=username, email=email, password=password, first_name=first_name,
        last_name=last_name, phone=phone, role=role, is_active=is_active,
    )
    account = None
    if role == User.Role.CUSTOMER:
        account = Account(user=user)
        if pin:
            account.set_pin(pin)
        account.save()
        notify(user, "Welcome!", f"Your account {account.account_number} is ready.")
    return user, account


def lookup_account(account_number):
    """Used by 'enter account number -> see the name' before sending money."""
    digits = "".join(ch for ch in str(account_number) if ch.isdigit())
    try:
        account = Account.objects.select_related("user").get(account_number=digits)
    except Account.DoesNotExist:
        raise AccountNotFound("No account found with that number.")
    if account.status != Account.Status.ACTIVE:
        raise AccountInactive("This account cannot receive money.")
    return account


def verify_pin(account, raw_pin):
    """Runs OUTSIDE the money transaction so failed attempts are saved even when we raise."""
    now = timezone.now()
    if account.pin_locked_until and account.pin_locked_until > now:
        raise PinLocked("Too many wrong PINs. Your PIN is locked, try again later.")
    if not raw_pin:
        raise InvalidPin("PIN is required.")
    if account.check_pin(raw_pin):
        if account.pin_failed_attempts or account.pin_locked_until:
            account.pin_failed_attempts = 0
            account.pin_locked_until = None
            account.save(update_fields=["pin_failed_attempts", "pin_locked_until"])
        return
    account.pin_failed_attempts += 1
    left = PIN_MAX_ATTEMPTS - account.pin_failed_attempts
    if left <= 0:
        account.pin_locked_until = now + PIN_LOCK_TIME
        account.pin_failed_attempts = 0
    account.save(update_fields=["pin_failed_attempts", "pin_locked_until"])
    if left <= 0:
        raise PinLocked("Too many wrong PINs. Your PIN is locked for 30 minutes.")
    raise InvalidPin(f"Incorrect PIN. {left} attempt(s) left.")


# --------------------------------------------------------------------------- #
# Idempotency + record creation
# --------------------------------------------------------------------------- #
def _find_by_key(actor, key):
    if not key:
        return None
    return Transaction.objects.filter(initiated_by=actor, idempotency_key=key).first()


def _replay(actor, key, tx_type, amount, sender, receiver):
    """If this key was used before, return that transaction (after checking it is the SAME request)."""
    existing = _find_by_key(actor, key)
    if not existing:
        return None
    same = (
        existing.type == tx_type and existing.amount == amount
        and existing.sender_id == (sender.pk if sender else None)
        and existing.receiver_id == (receiver.pk if receiver else None)
    )
    if not same:
        raise DuplicateRequest()
    return existing


def _begin(*, actor, key, tx_type, amount, sender=None, receiver=None, description="", reverses=None):
    """Step 1: insert the PENDING row. The UNIQUE constraint wins any race between two identical requests."""
    try:
        with transaction.atomic():
            return Transaction.objects.create(
                type=tx_type, amount=amount, sender=sender, receiver=receiver, initiated_by=actor,
                description=description[:140], idempotency_key=key, reverses=reverses,
            )
    except IntegrityError:
        existing = _find_by_key(actor, key)
        if existing:
            return existing
        raise


def _finish(tx):
    """Step 2: process if still PENDING. Safe to call many times."""
    if tx.status != S.PENDING:
        return tx
    try:
        return process_transaction(tx.pk)
    except Exception:  # unknown outcome (DB hiccup...). NEVER guess: leave PENDING, client checks status.
        log.exception("Processing %s hit an unexpected error", tx.reference)
        return Transaction.objects.get(pk=tx.pk)


# --------------------------------------------------------------------------- #
# The money mover
# --------------------------------------------------------------------------- #
def process_transaction(tx_id):
    try:
        with transaction.atomic():
            tx = Transaction.objects.select_for_update().get(pk=tx_id)
            if tx.status != S.PENDING:  # someone else already finished it
                return tx
            _execute(tx)
        return tx
    except BankingError as exc:  # business failure -> whole atomic block rolled back -> mark FAILED
        return _fail(tx_id, exc.message)


def _post(tx, account, direction, ):
    D = LedgerEntry.Direction
    account.balance += tx.amount if direction == D.CREDIT else -tx.amount
    account.save(update_fields=["balance"])
    LedgerEntry.objects.create(transaction=tx, account=account, direction=direction,
                               amount=tx.amount, balance_after=account.balance)


def _execute(tx):
    """Runs INSIDE the atomic block of process_transaction."""
    ids = [i for i in (tx.sender_id, tx.receiver_id) if i]
    locked = {a.pk: a for a in Account.objects.select_for_update().filter(pk__in=ids).order_by("pk")}
    sender, receiver = locked.get(tx.sender_id), locked.get(tx.receiver_id)

    if tx.type == T.REVERSAL:
        original = Transaction.objects.select_for_update().get(pk=tx.reverses_id)
        if original.status != S.COMPLETED:
            raise ReversalNotAllowed("Original transaction is not in a reversible state.")

    if sender:
        if sender.status != Account.Status.ACTIVE:
            raise AccountInactive("Sender account is not active.")
        if sender.balance < tx.amount:
            raise InsufficientFunds(f"Insufficient funds. Balance is {_kes(sender.balance)}.")
        _post(tx, sender, LedgerEntry.Direction.DEBIT)

    if receiver:
        if receiver.status != Account.Status.ACTIVE:
            raise AccountInactive("Receiving account is not active.")
        _post(tx, receiver, LedgerEntry.Direction.CREDIT)

    tx.status = S.COMPLETED
    tx.completed_at = timezone.now()
    tx.save(update_fields=["status", "completed_at"])

    if tx.type == T.REVERSAL:
        Transaction.objects.filter(pk=tx.reverses_id).update(status=S.REVERSED)

    _notify_completed(tx, sender, receiver)


def _fail(tx_id, reason):
    with transaction.atomic():
        tx = Transaction.objects.select_for_update().get(pk=tx_id)
        if tx.status != S.PENDING:
            return tx
        tx.status = S.FAILED
        tx.failure_reason = reason[:255]
        tx.completed_at = timezone.now()
        tx.save(update_fields=["status", "failure_reason", "completed_at"])
        notify(tx.initiated_by, "Transaction failed",
               f"{tx.reference} Failed. {reason} No money was deducted.", Notification.Kind.ALERT, tx)
    return tx


def _notify_completed(tx, sender, receiver):
    when = timezone.localtime(tx.completed_at).strftime("%d/%m/%y at %I:%M %p")
    ref, amt, K = tx.reference, _kes(tx.amount), Notification.Kind
    if tx.type == T.DEPOSIT:
        notify(receiver.user, "Deposit confirmed",
               f"{ref} Confirmed. {amt} deposited on {when}. New balance is {_kes(receiver.balance)}.", K.CREDIT, tx)
    elif tx.type == T.WITHDRAWAL:
        notify(sender.user, "Withdrawal confirmed",
               f"{ref} Confirmed. {amt} withdrawn on {when}. New balance is {_kes(sender.balance)}.", K.DEBIT, tx)
    elif tx.type == T.TRANSFER:
        notify(sender.user, "Money sent",
               f"{ref} Confirmed. {amt} sent to {receiver.owner_name.upper()} {receiver.account_number} on {when}. "
               f"New balance is {_kes(sender.balance)}.", K.DEBIT, tx)
        notify(receiver.user, "Money received",
               f"{ref} Confirmed. You have received {amt} from {sender.owner_name.upper()} {sender.account_number} "
               f"on {when}. New balance is {_kes(receiver.balance)}.", K.CREDIT, tx)
    elif tx.type == T.REVERSAL:
        original = tx.reverses
        notify(receiver.user, "Reversal successful",
               f"{ref} Confirmed. Transaction {original.reference} was reversed. {amt} returned to your account. "
               f"New balance is {_kes(receiver.balance)}.", K.CREDIT, tx)
        notify(sender.user, "Reversal processed",
               f"{ref} Confirmed. {amt} was debited to reverse transaction {original.reference}. "
               f"New balance is {_kes(sender.balance)}.", K.DEBIT, tx)


def expire_stale_pending(max_age=PENDING_TIMEOUT):
    """
    Reconciliation job. Run every minute (cron / Celery beat / admin endpoint).
    A PENDING row older than max_age means the money never moved (see module docstring),
    so it is safe to mark FAILED. The row lock in _fail() makes this race-free.
    """
    cutoff = timezone.now() - max_age
    ids = list(Transaction.objects.filter(status=S.PENDING, created_at__lt=cutoff).values_list("pk", flat=True))
    for pk in ids:
        _fail(pk, "The transaction timed out before completing.")
    return len(ids)


# --------------------------------------------------------------------------- #
# Limits
# --------------------------------------------------------------------------- #
def _daily_total(account):
    start = timezone.localtime().replace(hour=0, minute=0, second=0, microsecond=0)
    total = Transaction.objects.filter(
        sender=account, type__in=[T.TRANSFER, T.WITHDRAWAL],
        status__in=[S.PENDING, S.COMPLETED], created_at__gte=start,
    ).aggregate(t=Sum("amount"))["t"]
    return total or Decimal("0")


def _check_limit(account, amount):
    if _daily_total(account) + amount > DAILY_LIMIT:
        raise LimitExceeded(f"Daily limit of {_kes(DAILY_LIMIT)} would be exceeded.")


# --------------------------------------------------------------------------- #
# Public operations
# --------------------------------------------------------------------------- #
def deposit(*, actor, account, amount, idempotency_key, description=""):
    """
    In real life customers deposit via a branch/agent/ATM, so normally only staff credit accounts.
    For learning we let customers self-deposit unless BANK_ALLOW_SELF_DEPOSIT = False.
    """
    if not actor.is_bank_admin and not getattr(settings, "BANK_ALLOW_SELF_DEPOSIT", True):
        raise NotAllowed("Deposits are handled by bank staff.")
    amount = _money(amount)
    existing = _replay(actor, idempotency_key, T.DEPOSIT, amount, None, account)
    if existing:
        return _finish(existing)
    tx = _begin(actor=actor, key=idempotency_key, tx_type=T.DEPOSIT, amount=amount,
                receiver=account, description=description or "Deposit")
    return _finish(tx)


def withdraw(*, actor, account, amount, idempotency_key, pin=None, description=""):
    amount = _money(amount)
    existing = _replay(actor, idempotency_key, T.WITHDRAWAL, amount, account, None)
    if existing:
        return _finish(existing)
    if not actor.is_bank_admin:  # customers prove identity with a PIN; staff are authenticated by role
        verify_pin(account, pin)
        _check_limit(account, amount)
    tx = _begin(actor=actor, key=idempotency_key, tx_type=T.WITHDRAWAL, amount=amount,
                sender=account, description=description or "Withdrawal")
    return _finish(tx)


def transfer(*, actor, sender, receiver_account_number, amount, idempotency_key, pin=None, description=""):
    amount = _money(amount)
    receiver = lookup_account(receiver_account_number)
    if receiver.pk == sender.pk:
        raise InvalidAmount("You cannot send money to your own account.")
    existing = _replay(actor, idempotency_key, T.TRANSFER, amount, sender, receiver)
    if existing:  # a retry after a network drop lands here and gets the ORIGINAL result
        return _finish(existing)
    verify_pin(sender, pin)
    _check_limit(sender, amount)
    tx = _begin(actor=actor, key=idempotency_key, tx_type=T.TRANSFER, amount=amount,
                sender=sender, receiver=receiver, description=description)
    return _finish(tx)


# --------------------------------------------------------------------------- #
# Reversals
# --------------------------------------------------------------------------- #
def request_reversal(*, user, tx_slug, reason):
    account = getattr(user, "account", None)
    tx = Transaction.objects.filter(slug=tx_slug, type=T.TRANSFER, sender=account).select_related("receiver__user").first() if account else None
    if not tx:
        raise TransactionNotFound("Transfer not found.")
    if tx.status != S.COMPLETED:
        raise ReversalNotAllowed("Only completed transfers can be reversed.")
    if timezone.now() - tx.completed_at > REVERSAL_WINDOW:
        raise ReversalNotAllowed("The 24-hour reversal window has passed. Contact support.")
    try:
        with transaction.atomic():
            rr = ReversalRequest.objects.create(transaction=tx, requested_by=user, reason=reason)
    except IntegrityError:
        raise ReversalNotAllowed("A reversal was already requested for this transaction.")
    notify(user, "Reversal requested", f"Your reversal request for {tx.reference} was received.")
    notify_admins("New reversal request", f"{user.display_name} requested reversal of {tx.reference} ({_kes(tx.amount)}).")
    return rr


def approve_reversal(*, admin, reversal, note=""):
    """Returns (reversal_request, reversal_transaction). Fails safely if the receiver already spent the money."""
    if reversal.status != ReversalRequest.Status.PENDING:
        raise ReversalNotAllowed("This request was already reviewed.")
    original = reversal.transaction
    attempt = original.reversals.count()  # new key per attempt so a failed try can be retried later
    rev = _begin(actor=admin, key=f"reversal-{original.reference}-{attempt}", tx_type=T.REVERSAL,
                 amount=original.amount, sender=original.receiver, receiver=original.sender,
                 description=f"Reversal of {original.reference}", reverses=original)
    rev = _finish(rev)
    if rev.status == S.COMPLETED:
        reversal.status = ReversalRequest.Status.APPROVED
        reversal.reviewed_by, reversal.review_note, reversal.reviewed_at = admin, note, timezone.now()
        reversal.save(update_fields=["status", "reviewed_by", "review_note", "reviewed_at"])
    return reversal, rev


def reject_reversal(*, admin, reversal, note=""):
    if reversal.status != ReversalRequest.Status.PENDING:
        raise ReversalNotAllowed("This request was already reviewed.")
    reversal.status = ReversalRequest.Status.REJECTED
    reversal.reviewed_by, reversal.review_note, reversal.reviewed_at = admin, note, timezone.now()
    reversal.save(update_fields=["status", "reviewed_by", "review_note", "reviewed_at"])
    notify(reversal.requested_by, "Reversal rejected",
           f"Your reversal request for {reversal.transaction.reference} was rejected. {note}".strip(),
           Notification.Kind.ALERT, reversal.transaction)
    return reversal


# --------------------------------------------------------------------------- #
# Read helpers (statements, dashboards)
# --------------------------------------------------------------------------- #
def transactions_for_account(account):
    return (Transaction.objects.filter(Q(sender=account) | Q(receiver=account))
            .select_related("sender__user", "receiver__user", "reverses"))


def customer_dashboard(account):
    month_start = timezone.localtime().replace(day=1, hour=0, minute=0, second=0, microsecond=0)
    done = Transaction.objects.filter(status=S.COMPLETED, created_at__gte=month_start)
    zero = Decimal("0")
    used = _daily_total(account)
    return {
        "balance": account.balance,
        "account_number": account.account_number,
        "status": account.status,
        "money_in_this_month": done.filter(receiver=account).aggregate(t=Sum("amount"))["t"] or zero,
        "money_out_this_month": done.filter(sender=account).aggregate(t=Sum("amount"))["t"] or zero,
        "daily_limit": DAILY_LIMIT,
        "daily_used": used,
        "daily_remaining": max(DAILY_LIMIT - used, zero),
        "pending_count": transactions_for_account(account).filter(status=S.PENDING).count(),
        "recent": transactions_for_account(account)[:5],
    }


def admin_dashboard():
    today = timezone.localtime().replace(hour=0, minute=0, second=0, microsecond=0)
    by_status = dict(Transaction.objects.values_list("status").annotate(n=Count("id")))
    return {
        "total_customers": User.objects.filter(role=User.Role.CUSTOMER).count(),
        "total_deposits_held": Account.objects.aggregate(t=Sum("balance"))["t"] or Decimal("0"),
        "frozen_accounts": Account.objects.filter(status=Account.Status.FROZEN).count(),
        "transactions_by_status": by_status,
        "volume_today": Transaction.objects.filter(status=S.COMPLETED, created_at__gte=today).aggregate(t=Sum("amount"))["t"] or Decimal("0"),
        "pending_reversals": ReversalRequest.objects.filter(status=ReversalRequest.Status.PENDING).count(),
        "recent": Transaction.objects.select_related("sender__user", "receiver__user")[:10],
    }
