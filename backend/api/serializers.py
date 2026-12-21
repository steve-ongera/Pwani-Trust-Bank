"""
api/serializers.py

Rules:
  * Output serializers expose `slug`, never the numeric `id`.
  * Balances are READ-ONLY everywhere. Money only moves through services.py.
  * Input serializers only validate shape; business rules live in services.py.
"""
from decimal import Decimal

from django.contrib.auth.password_validation import validate_password
from django.utils import timezone
from rest_framework import serializers
from rest_framework_simplejwt.serializers import TokenObtainPairSerializer

from . import services
from .models import Account, Notification, ReversalRequest, Transaction, User

PIN_FIELD = dict(min_length=4, max_length=4)


class PinField(serializers.RegexField):
    def __init__(self, **kwargs):
        super().__init__(r"^\d{4}$", error_messages={"invalid": "PIN must be exactly 4 digits."}, **kwargs)


class MoneyField(serializers.DecimalField):
    def __init__(self, **kwargs):
        super().__init__(max_digits=14, decimal_places=2, min_value=Decimal("1.00"), **kwargs)


# --------------------------------------------------------------------------- #
# Accounts & users
# --------------------------------------------------------------------------- #
class AccountSerializer(serializers.ModelSerializer):
    owner_name = serializers.CharField(read_only=True)

    class Meta:
        model = Account
        fields = ["slug", "account_number", "owner_name", "balance", "status", "created_at"]
        read_only_fields = fields


class AdminAccountSerializer(AccountSerializer):
    """Admin can freeze/unfreeze (status). Balance still cannot be edited directly."""
    username = serializers.CharField(source="user.username", read_only=True)
    user_slug = serializers.CharField(source="user.slug", read_only=True)

    class Meta(AccountSerializer.Meta):
        fields = AccountSerializer.Meta.fields + ["username", "user_slug"]
        read_only_fields = [f for f in fields if f != "status"]


class AccountLookupSerializer(serializers.ModelSerializer):
    account_name = serializers.CharField(source="owner_name", read_only=True)

    class Meta:
        model = Account
        fields = ["account_number", "account_name"]


class UserSerializer(serializers.ModelSerializer):
    full_name = serializers.CharField(source="display_name", read_only=True)
    account = AccountSerializer(read_only=True)

    class Meta:
        model = User
        fields = ["slug", "username", "email", "first_name", "last_name", "full_name", "phone", "role", "account"]
        read_only_fields = fields


class RegisterSerializer(serializers.Serializer):
    username = serializers.CharField(max_length=150)
    email = serializers.EmailField()
    password = serializers.CharField(write_only=True)
    first_name = serializers.CharField(max_length=150)
    last_name = serializers.CharField(max_length=150)
    phone = serializers.CharField(max_length=20, required=False, allow_blank=True)
    pin = PinField(write_only=True)

    def validate_username(self, value):
        if User.objects.filter(username__iexact=value).exists():
            raise serializers.ValidationError("Username already taken.")
        return value

    def validate_email(self, value):
        if User.objects.filter(email__iexact=value).exists():
            raise serializers.ValidationError("Email already registered.")
        return value

    def validate_password(self, value):
        validate_password(value)
        return value

    def create(self, validated_data):
        user, _ = services.register_user(role=User.Role.CUSTOMER, **validated_data)
        return user


class LoginSerializer(TokenObtainPairSerializer):
    def validate(self, attrs):
        data = super().validate(attrs)
        data["user"] = UserSerializer(self.user).data
        return data


class AdminUserSerializer(serializers.ModelSerializer):
    password = serializers.CharField(write_only=True, required=False)
    pin = PinField(write_only=True, required=False)
    account = AccountSerializer(read_only=True)

    class Meta:
        model = User
        fields = ["slug", "username", "email", "first_name", "last_name", "phone", "role",
                  "is_active", "password", "pin", "account", "date_joined"]
        read_only_fields = ["slug", "date_joined"]

    def validate_password(self, value):
        validate_password(value)
        return value

    def create(self, validated_data):
        password = validated_data.pop("password", None)
        if not password:
            raise serializers.ValidationError({"password": "Password is required."})
        pin = validated_data.pop("pin", None)
        user, _ = services.register_user(password=password, pin=pin, **validated_data)
        return user

    def update(self, instance, validated_data):
        password = validated_data.pop("password", None)
        pin = validated_data.pop("pin", None)
        instance = super().update(instance, validated_data)
        if password:
            instance.set_password(password)
            instance.save(update_fields=["password"])
        account = getattr(instance, "account", None)
        if pin and account:
            account.set_pin(pin)
            account.pin_failed_attempts, account.pin_locked_until = 0, None
            account.save(update_fields=["pin_hash", "pin_failed_attempts", "pin_locked_until"])
        return instance


# --------------------------------------------------------------------------- #
# Transactions
# --------------------------------------------------------------------------- #
class TransactionSerializer(serializers.ModelSerializer):
    sender_name = serializers.SerializerMethodField()
    sender_account = serializers.SerializerMethodField()
    receiver_name = serializers.SerializerMethodField()
    receiver_account = serializers.SerializerMethodField()
    direction = serializers.SerializerMethodField()
    can_reverse = serializers.SerializerMethodField()
    reverses_reference = serializers.CharField(source="reverses.reference", read_only=True, default=None)

    class Meta:
        model = Transaction
        fields = ["slug", "reference", "type", "status", "amount", "description", "failure_reason",
                  "idempotency_key", "sender_name", "sender_account", "receiver_name", "receiver_account",
                  "direction", "can_reverse", "reverses_reference", "created_at", "completed_at"]
        read_only_fields = fields

    def get_sender_name(self, tx):
        return tx.sender.owner_name if tx.sender else None

    def get_sender_account(self, tx):
        return tx.sender.account_number if tx.sender else None

    def get_receiver_name(self, tx):
        return tx.receiver.owner_name if tx.receiver else None

    def get_receiver_account(self, tx):
        return tx.receiver.account_number if tx.receiver else None

    def _my_account(self):
        request = self.context.get("request")
        return getattr(request.user, "account", None) if request else None

    def get_direction(self, tx):
        mine = self._my_account()
        if not mine:
            return None
        if tx.sender_id == mine.pk:
            return "OUT"
        if tx.receiver_id == mine.pk:
            return "IN"
        return None

    def get_can_reverse(self, tx):
        mine = self._my_account()
        if not mine or tx.type != Transaction.Type.TRANSFER or tx.status != Transaction.Status.COMPLETED:
            return False
        if tx.sender_id != mine.pk or not tx.completed_at:
            return False
        if timezone.now() - tx.completed_at > services.REVERSAL_WINDOW:
            return False
        return not ReversalRequest.objects.filter(transaction=tx).exists()


class _MoneyRequest(serializers.Serializer):
    amount = MoneyField()
    description = serializers.CharField(max_length=140, required=False, allow_blank=True, default="")
    # The React app generates ONE uuid per "attempt" and re-sends the same value on retry.
    idempotency_key = serializers.CharField(min_length=8, max_length=64)


class DepositSerializer(_MoneyRequest):
    pass


class WithdrawSerializer(_MoneyRequest):
    pin = PinField(write_only=True, required=False)


class TransferSerializer(_MoneyRequest):
    receiver_account_number = serializers.RegexField(r"^\d{12}$", error_messages={"invalid": "Account number must be 12 digits."})
    pin = PinField(write_only=True)


# --------------------------------------------------------------------------- #
# Reversals
# --------------------------------------------------------------------------- #
class ReversalRequestSerializer(serializers.ModelSerializer):
    transaction = TransactionSerializer(read_only=True)
    requested_by_name = serializers.CharField(source="requested_by.display_name", read_only=True)

    class Meta:
        model = ReversalRequest
        fields = ["slug", "transaction", "reason", "status", "review_note",
                  "requested_by_name", "created_at", "reviewed_at"]
        read_only_fields = fields


class ReversalCreateSerializer(serializers.Serializer):
    transaction_slug = serializers.SlugField()
    reason = serializers.CharField(min_length=5, max_length=255)


class ReversalReviewSerializer(serializers.Serializer):
    note = serializers.CharField(max_length=255, required=False, allow_blank=True, default="")


# --------------------------------------------------------------------------- #
# Notifications
# --------------------------------------------------------------------------- #
class NotificationSerializer(serializers.ModelSerializer):
    transaction_reference = serializers.CharField(source="transaction.reference", read_only=True, default=None)

    class Meta:
        model = Notification
        fields = ["slug", "title", "message", "kind", "is_read", "transaction_reference", "created_at"]
        read_only_fields = fields


class AdminNotificationSerializer(serializers.ModelSerializer):
    user = serializers.SlugRelatedField(slug_field="slug", queryset=User.objects.all())

    class Meta:
        model = Notification
        fields = ["slug", "user", "title", "message", "kind", "is_read", "created_at"]
        read_only_fields = ["slug", "created_at"]


class BroadcastSerializer(serializers.Serializer):
    title = serializers.CharField(max_length=80)
    message = serializers.CharField(max_length=300)
