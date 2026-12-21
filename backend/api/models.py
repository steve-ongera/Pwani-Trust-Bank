"""
api/models.py  (Django 5.1+)

Core ideas you are learning here:
  * Slugs        -> public, random IDs in URLs (/transactions/Xk3_9fQ.../) so nobody can
                    guess /transactions/1, /transactions/2 ...
  * Account      -> holds the balance. A DB CHECK constraint makes a negative balance
                    impossible even if our code has a bug.
  * Transaction  -> one money movement with a STATUS (like an M-Pesa message).
  * LedgerEntry  -> immutable debit/credit lines. The ledger is the audit trail:
                    sum of an account's entries must always equal its balance.
  * Idempotency  -> (initiated_by, idempotency_key) is UNIQUE, so a retried request
                    can never create a second transfer (no double sending).
"""
import secrets

from django.conf import settings
from django.contrib.auth.hashers import check_password, make_password
from django.contrib.auth.models import AbstractUser
from django.db import models
from django.db.models import Q

REF_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"  # no O/0/I/1 -> easy to read out loud


def new_slug():
    return secrets.token_urlsafe(12)  # ~96 bits of randomness, URL-safe


def new_reference():
    """M-Pesa style receipt code, e.g. 'TQ4K9X2LMA'."""
    return "".join(secrets.choice(REF_ALPHABET) for _ in range(10))


def new_account_number():
    """12-digit account number starting with 10, e.g. 108273645019."""
    return "10" + "".join(secrets.choice("0123456789") for _ in range(10))


# --------------------------------------------------------------------------- #
# Users
# --------------------------------------------------------------------------- #
class User(AbstractUser):
    class Role(models.TextChoices):
        ADMIN = "ADMIN", "Admin"
        CUSTOMER = "CUSTOMER", "Customer"

    slug = models.SlugField(max_length=32, unique=True, default=new_slug, editable=False)
    email = models.EmailField(unique=True)
    role = models.CharField(max_length=10, choices=Role.choices, default=Role.CUSTOMER)
    phone = models.CharField(max_length=20, blank=True)

    @property
    def is_bank_admin(self):
        return self.role == self.Role.ADMIN

    @property
    def display_name(self):
        return self.get_full_name().strip() or self.username

    def __str__(self):
        return f"{self.username} ({self.role})"


# --------------------------------------------------------------------------- #
# Accounts
# --------------------------------------------------------------------------- #
class Account(models.Model):
    class Status(models.TextChoices):
        ACTIVE = "ACTIVE", "Active"
        FROZEN = "FROZEN", "Frozen"  # cannot send OR receive

    slug = models.SlugField(max_length=32, unique=True, default=new_slug, editable=False)
    user = models.OneToOneField(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="account")
    account_number = models.CharField(max_length=12, unique=True, default=new_account_number, editable=False)
    balance = models.DecimalField(max_digits=14, decimal_places=2, default=0)  # NEVER use float for money
    status = models.CharField(max_length=10, choices=Status.choices, default=Status.ACTIVE)

    # Transaction PIN (like your M-Pesa PIN) - stored hashed, locked after repeated failures
    pin_hash = models.CharField(max_length=128, blank=True)
    pin_failed_attempts = models.PositiveSmallIntegerField(default=0)
    pin_locked_until = models.DateTimeField(null=True, blank=True)

    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [
            models.CheckConstraint(condition=Q(balance__gte=0), name="account_balance_non_negative"),
        ]

    @property
    def owner_name(self):
        return self.user.display_name

    def set_pin(self, raw_pin):
        self.pin_hash = make_password(raw_pin)

    def check_pin(self, raw_pin):
        return bool(self.pin_hash) and check_password(raw_pin, self.pin_hash)

    def __str__(self):
        return f"{self.account_number} - {self.owner_name}"


# --------------------------------------------------------------------------- #
# Transactions
# --------------------------------------------------------------------------- #
class Transaction(models.Model):
    class Type(models.TextChoices):
        DEPOSIT = "DEPOSIT", "Deposit"
        WITHDRAWAL = "WITHDRAWAL", "Withdrawal"
        TRANSFER = "TRANSFER", "Transfer"
        REVERSAL = "REVERSAL", "Reversal"

    class Status(models.TextChoices):
        PENDING = "PENDING", "Pending"      # recorded, money NOT moved yet
        COMPLETED = "COMPLETED", "Completed"  # money moved (both sides, atomically)
        FAILED = "FAILED", "Failed"        # money NOT moved, reason stored
        REVERSED = "REVERSED", "Reversed"    # was completed, later reversed

    slug = models.SlugField(max_length=32, unique=True, default=new_slug, editable=False)
    reference = models.CharField(max_length=10, unique=True, default=new_reference, editable=False)
    type = models.CharField(max_length=12, choices=Type.choices)
    status = models.CharField(max_length=10, choices=Status.choices, default=Status.PENDING)
    amount = models.DecimalField(max_digits=14, decimal_places=2)

    # PROTECT: you can never delete an account/user that has history. Banks keep records.
    sender = models.ForeignKey(Account, null=True, blank=True, on_delete=models.PROTECT, related_name="sent_transactions")
    receiver = models.ForeignKey(Account, null=True, blank=True, on_delete=models.PROTECT, related_name="received_transactions")
    initiated_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="initiated_transactions")

    description = models.CharField(max_length=140, blank=True)
    idempotency_key = models.CharField(max_length=64, null=True, blank=True)
    reverses = models.ForeignKey("self", null=True, blank=True, on_delete=models.PROTECT, related_name="reversals")
    failure_reason = models.CharField(max_length=255, blank=True)

    created_at = models.DateTimeField(auto_now_add=True, db_index=True)
    completed_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["-created_at"]
        indexes = [models.Index(fields=["status", "created_at"])]
        constraints = [
            models.CheckConstraint(condition=Q(amount__gt=0), name="tx_amount_positive"),
            # Same user + same key => same transaction. This is what stops double sending.
            models.UniqueConstraint(fields=["initiated_by", "idempotency_key"], name="tx_idempotency_unique"),
            # A transaction can be successfully reversed only ONCE.
            models.UniqueConstraint(
                fields=["reverses"],
                condition=Q(type="REVERSAL", status="COMPLETED"),
                name="tx_single_completed_reversal",
            ),
        ]

    def __str__(self):
        return f"{self.reference} {self.type} {self.amount} {self.status}"


class LedgerEntry(models.Model):
    """Immutable. One line per balance change. Never updated, never deleted."""

    class Direction(models.TextChoices):
        DEBIT = "DEBIT", "Debit"    # money OUT of the account
        CREDIT = "CREDIT", "Credit"  # money INTO the account

    transaction = models.ForeignKey(Transaction, on_delete=models.CASCADE, related_name="entries")
    account = models.ForeignKey(Account, on_delete=models.PROTECT, related_name="ledger")
    direction = models.CharField(max_length=6, choices=Direction.choices)
    amount = models.DecimalField(max_digits=14, decimal_places=2)
    balance_after = models.DecimalField(max_digits=14, decimal_places=2)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at", "-id"]

    def save(self, *args, **kwargs):
        if self.pk:
            raise ValueError("Ledger entries are immutable.")
        super().save(*args, **kwargs)

    def delete(self, *args, **kwargs):
        raise ValueError("Ledger entries cannot be deleted.")


# --------------------------------------------------------------------------- #
# Reversals (customer asks, admin decides - like Safaricom's reversal desk)
# --------------------------------------------------------------------------- #
class ReversalRequest(models.Model):
    class Status(models.TextChoices):
        PENDING = "PENDING", "Pending"
        APPROVED = "APPROVED", "Approved"
        REJECTED = "REJECTED", "Rejected"

    slug = models.SlugField(max_length=32, unique=True, default=new_slug, editable=False)
    transaction = models.OneToOneField(Transaction, on_delete=models.PROTECT, related_name="reversal_request")
    requested_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="reversal_requests")
    reason = models.CharField(max_length=255)
    status = models.CharField(max_length=10, choices=Status.choices, default=Status.PENDING)
    reviewed_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.PROTECT, related_name="reversal_reviews")
    review_note = models.CharField(max_length=255, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    reviewed_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["-created_at"]


# --------------------------------------------------------------------------- #
# Notifications (the React navbar polls these; swap for Channels/WebSockets later)
# --------------------------------------------------------------------------- #
class Notification(models.Model):
    class Kind(models.TextChoices):
        INFO = "INFO", "Info"
        CREDIT = "CREDIT", "Money received"
        DEBIT = "DEBIT", "Money sent"
        ALERT = "ALERT", "Alert"

    slug = models.SlugField(max_length=32, unique=True, default=new_slug, editable=False)
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="notifications")
    transaction = models.ForeignKey(Transaction, null=True, blank=True, on_delete=models.SET_NULL, related_name="notifications")
    title = models.CharField(max_length=80)
    message = models.CharField(max_length=300)
    kind = models.CharField(max_length=8, choices=Kind.choices, default=Kind.INFO)
    is_read = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        ordering = ["-created_at"]
