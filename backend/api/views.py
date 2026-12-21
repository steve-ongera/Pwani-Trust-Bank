"""
api/views.py - thin HTTP layer. Business rules are in services.py.

Security model:
  * Customer endpoints ONLY ever touch request.user.account (never an id from the URL),
    so a customer cannot read or move someone else's money by guessing links.
  * Every object in a URL is addressed by an unguessable `slug`.
  * Admin endpoints require role == ADMIN.
"""
from django.db.models import Q
from django.db.models.deletion import ProtectedError
from django.utils.dateparse import parse_datetime
from rest_framework import mixins, status, viewsets
from rest_framework.decorators import action
from rest_framework.permissions import AllowAny, BasePermission, IsAuthenticated
from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle
from rest_framework.views import APIView
from rest_framework_simplejwt.exceptions import TokenError
from rest_framework_simplejwt.tokens import RefreshToken
from rest_framework_simplejwt.views import TokenObtainPairView

from . import services
from .models import Account, Notification, ReversalRequest, Transaction, User
from .serializers import (
    AccountLookupSerializer, AccountSerializer, AdminAccountSerializer, AdminNotificationSerializer,
    AdminUserSerializer, BroadcastSerializer, DepositSerializer, LoginSerializer, NotificationSerializer,
    RegisterSerializer, ReversalCreateSerializer, ReversalRequestSerializer, ReversalReviewSerializer,
    TransactionSerializer, TransferSerializer, UserSerializer, WithdrawSerializer,
)


# --------------------------------------------------------------------------- #
# Shared plumbing
# --------------------------------------------------------------------------- #
class IsBankAdmin(BasePermission):
    def has_permission(self, request, view):
        return bool(request.user and request.user.is_authenticated and request.user.role == User.Role.ADMIN)


class IsCustomer(BasePermission):
    def has_permission(self, request, view):
        return bool(request.user and request.user.is_authenticated and request.user.role == User.Role.CUSTOMER)


class BankingErrorMixin:
    """Turns services.BankingError into clean JSON: {"error": "<code>", "detail": "<message>"}."""

    def handle_exception(self, exc):
        if isinstance(exc, services.BankingError):
            return Response({"error": exc.code, "detail": exc.message}, status=exc.http_status)
        return super().handle_exception(exc)


class ScopedThrottleMixin:
    throttle_classes = [ScopedRateThrottle]


def tx_response(tx, request):
    """
    201 COMPLETED -> done
    202 PENDING   -> outcome not known yet; poll /transactions/by-key/<key>/ (do NOT send again with a new key)
    422 FAILED    -> money was NOT moved; reason included
    """
    data = TransactionSerializer(tx, context={"request": request}).data
    if tx.status == Transaction.Status.COMPLETED:
        return Response({"message": f"{tx.reference} Confirmed.", "transaction": data}, status=status.HTTP_201_CREATED)
    if tx.status == Transaction.Status.PENDING:
        return Response({"message": "Your transaction is being processed. Check its status before trying again.",
                         "transaction": data}, status=status.HTTP_202_ACCEPTED)
    return Response({"error": "transaction_failed", "detail": tx.failure_reason, "transaction": data},
                    status=status.HTTP_422_UNPROCESSABLE_ENTITY)


def delete_or_conflict(instance):
    try:
        instance.delete()
    except ProtectedError:
        return Response({"error": "has_history", "detail": "This record has financial history and cannot be deleted. "
                         "Deactivate/freeze it instead."}, status=status.HTTP_409_CONFLICT)
    return Response(status=status.HTTP_204_NO_CONTENT)


# --------------------------------------------------------------------------- #
# Auth
# --------------------------------------------------------------------------- #
class RegisterView(BankingErrorMixin, ScopedThrottleMixin, APIView):
    permission_classes = [AllowAny]
    authentication_classes = []
    throttle_scope = "login"

    def post(self, request):
        s = RegisterSerializer(data=request.data)
        s.is_valid(raise_exception=True)
        user = s.save()
        refresh = RefreshToken.for_user(user)
        return Response({"access": str(refresh.access_token), "refresh": str(refresh),
                         "user": UserSerializer(user).data}, status=status.HTTP_201_CREATED)


class LoginView(ScopedThrottleMixin, TokenObtainPairView):
    serializer_class = LoginSerializer
    throttle_scope = "login"


class LogoutView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request):
        try:
            RefreshToken(request.data.get("refresh", "")).blacklist()
        except TokenError:
            pass  # already invalid: the goal (logged out) is reached anyway
        return Response(status=status.HTTP_204_NO_CONTENT)


class MeView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        return Response(UserSerializer(request.user).data)


# --------------------------------------------------------------------------- #
# Customer: dashboard, account, lookup
# --------------------------------------------------------------------------- #
class DashboardView(BankingErrorMixin, APIView):
    permission_classes = [IsCustomer]

    def get(self, request):
        data = services.customer_dashboard(request.user.account)
        data["recent"] = TransactionSerializer(data["recent"], many=True, context={"request": request}).data
        return Response(data)


class MyAccountView(APIView):
    permission_classes = [IsCustomer]

    def get(self, request):
        return Response(AccountSerializer(request.user.account).data)


class AccountLookupView(BankingErrorMixin, ScopedThrottleMixin, APIView):
    """GET /accounts/lookup/108273645019/ -> {"account_number": ..., "account_name": "JANE WANJIRU"}"""
    permission_classes = [IsCustomer]
    throttle_scope = "lookup"  # slows down people trying to scan for valid account numbers

    def get(self, request, account_number):
        account = services.lookup_account(account_number)
        return Response(AccountLookupSerializer(account).data)


# --------------------------------------------------------------------------- #
# Customer: money movement
# --------------------------------------------------------------------------- #
class _MoneyView(BankingErrorMixin, ScopedThrottleMixin, APIView):
    permission_classes = [IsCustomer]
    throttle_scope = "money"


class DepositView(_MoneyView):
    def post(self, request):
        s = DepositSerializer(data=request.data)
        s.is_valid(raise_exception=True)
        tx = services.deposit(actor=request.user, account=request.user.account, **s.validated_data)
        return tx_response(tx, request)


class WithdrawView(_MoneyView):
    def post(self, request):
        s = WithdrawSerializer(data=request.data)
        s.is_valid(raise_exception=True)
        tx = services.withdraw(actor=request.user, account=request.user.account, **s.validated_data)
        return tx_response(tx, request)


class TransferView(_MoneyView):
    def post(self, request):
        s = TransferSerializer(data=request.data)
        s.is_valid(raise_exception=True)
        tx = services.transfer(actor=request.user, sender=request.user.account, **s.validated_data)
        return tx_response(tx, request)


class TransactionByKeyView(BankingErrorMixin, APIView):
    """
    The "did my money go through?" endpoint after a dropped connection.
    The client still has its idempotency_key even if it never got a response.
    """
    permission_classes = [IsAuthenticated]

    def get(self, request, key):
        tx = Transaction.objects.filter(initiated_by=request.user, idempotency_key=key) \
            .select_related("sender__user", "receiver__user", "reverses").first()
        if not tx:
            return Response({"status": "NOT_FOUND",
                             "detail": "We have no record of this request. No money moved. "
                                       "It is safe to retry with the SAME key."}, status=status.HTTP_404_NOT_FOUND)
        if tx.status == Transaction.Status.PENDING:  # nudge it along; safe because processing is idempotent
            tx = services._finish(tx)
        return Response({"status": tx.status,
                         "transaction": TransactionSerializer(tx, context={"request": request}).data})


class CustomerTransactionViewSet(BankingErrorMixin, viewsets.ReadOnlyModelViewSet):
    """Mini-statement. GET /transactions/?type=TRANSFER&status=COMPLETED&search=TQ4K"""
    permission_classes = [IsCustomer]
    serializer_class = TransactionSerializer
    lookup_field = "slug"

    def get_queryset(self):
        qs = services.transactions_for_account(self.request.user.account)
        p = self.request.query_params
        if p.get("type"):
            qs = qs.filter(type=p["type"].upper())
        if p.get("status"):
            qs = qs.filter(status=p["status"].upper())
        if p.get("search"):
            qs = qs.filter(Q(reference__icontains=p["search"]) | Q(description__icontains=p["search"]))
        return qs


class CustomerReversalViewSet(BankingErrorMixin, mixins.CreateModelMixin, mixins.ListModelMixin,
                              mixins.RetrieveModelMixin, viewsets.GenericViewSet):
    permission_classes = [IsCustomer]
    serializer_class = ReversalRequestSerializer
    lookup_field = "slug"

    def get_queryset(self):
        return ReversalRequest.objects.filter(requested_by=self.request.user) \
            .select_related("transaction__sender__user", "transaction__receiver__user", "requested_by")

    def create(self, request, *args, **kwargs):
        s = ReversalCreateSerializer(data=request.data)
        s.is_valid(raise_exception=True)
        rr = services.request_reversal(user=request.user, tx_slug=s.validated_data["transaction_slug"],
                                       reason=s.validated_data["reason"])
        return Response(ReversalRequestSerializer(rr, context={"request": request}).data, status=status.HTTP_201_CREATED)


# --------------------------------------------------------------------------- #
# Notifications (customers AND admins)
# --------------------------------------------------------------------------- #
class NotificationViewSet(BankingErrorMixin, mixins.ListModelMixin, mixins.RetrieveModelMixin, viewsets.GenericViewSet):
    """
    Poll every ~5s from the navbar:  GET /notifications/?since=2026-12-21T10:00:00Z
    (Later you can replace polling with Django Channels / WebSockets - same serializer.)
    """
    permission_classes = [IsAuthenticated]
    serializer_class = NotificationSerializer
    lookup_field = "slug"

    def get_queryset(self):
        qs = Notification.objects.filter(user=self.request.user).select_related("transaction")
        since = parse_datetime(self.request.query_params.get("since", "") or "")
        if since:
            qs = qs.filter(created_at__gt=since)
        if self.request.query_params.get("unread") == "1":
            qs = qs.filter(is_read=False)
        return qs

    @action(detail=False, methods=["get"], url_path="unread-count")
    def unread_count(self, request):
        return Response({"unread": self.get_queryset().filter(is_read=False).count()})

    @action(detail=False, methods=["post"], url_path="mark-all-read")
    def mark_all_read(self, request):
        n = Notification.objects.filter(user=request.user, is_read=False).update(is_read=True)
        return Response({"marked": n})

    @action(detail=True, methods=["post"])
    def read(self, request, slug=None):
        n = self.get_object()
        n.is_read = True
        n.save(update_fields=["is_read"])
        return Response(self.get_serializer(n).data)


# --------------------------------------------------------------------------- #
# ADMIN
# --------------------------------------------------------------------------- #
class AdminDashboardView(APIView):
    permission_classes = [IsBankAdmin]

    def get(self, request):
        data = services.admin_dashboard()
        data["recent"] = TransactionSerializer(data["recent"], many=True, context={"request": request}).data
        return Response(data)


class AdminUserViewSet(BankingErrorMixin, viewsets.ModelViewSet):
    """Full CRUD on users. Deleting a user with history deactivates them instead (banks keep records)."""
    permission_classes = [IsBankAdmin]
    serializer_class = AdminUserSerializer
    lookup_field = "slug"
    queryset = User.objects.select_related("account").order_by("-date_joined")

    def get_queryset(self):
        qs = super().get_queryset()
        p = self.request.query_params
        if p.get("role"):
            qs = qs.filter(role=p["role"].upper())
        if p.get("search"):
            s = p["search"]
            qs = qs.filter(Q(username__icontains=s) | Q(email__icontains=s) | Q(first_name__icontains=s)
                           | Q(last_name__icontains=s) | Q(account__account_number__icontains=s))
        return qs

    def destroy(self, request, *args, **kwargs):
        user = self.get_object()
        if user.pk == request.user.pk:
            return Response({"error": "not_allowed", "detail": "You cannot delete yourself."}, status=403)
        account = getattr(user, "account", None)
        if account and account.balance > 0:
            return Response({"error": "has_balance", "detail": "Withdraw or transfer the remaining balance first."}, status=409)
        try:
            user.delete()
        except ProtectedError:
            user.is_active = False
            user.save(update_fields=["is_active"])
            return Response({"detail": "User has transaction history, so the account was deactivated instead of deleted."})
        return Response(status=status.HTTP_204_NO_CONTENT)


class AdminAccountViewSet(BankingErrorMixin, mixins.ListModelMixin, mixins.RetrieveModelMixin,
                          mixins.UpdateModelMixin, mixins.DestroyModelMixin, viewsets.GenericViewSet):
    """Accounts are created together with a customer user. Balance changes ONLY via deposit/withdraw actions."""
    permission_classes = [IsBankAdmin]
    serializer_class = AdminAccountSerializer
    lookup_field = "slug"
    queryset = Account.objects.select_related("user").order_by("-created_at")

    def get_queryset(self):
        qs = super().get_queryset()
        s = self.request.query_params.get("search")
        if s:
            qs = qs.filter(Q(account_number__icontains=s) | Q(user__username__icontains=s)
                           | Q(user__first_name__icontains=s) | Q(user__last_name__icontains=s))
        return qs

    def destroy(self, request, *args, **kwargs):
        account = self.get_object()
        if account.balance > 0:
            return Response({"error": "has_balance", "detail": "Account still holds money."}, status=409)
        return delete_or_conflict(account)

    @action(detail=True, methods=["post"])
    def deposit(self, request, slug=None):
        s = DepositSerializer(data=request.data)
        s.is_valid(raise_exception=True)
        tx = services.deposit(actor=request.user, account=self.get_object(), **s.validated_data)
        return tx_response(tx, request)

    @action(detail=True, methods=["post"])
    def withdraw(self, request, slug=None):
        s = WithdrawSerializer(data=request.data)
        s.is_valid(raise_exception=True)
        data = {k: v for k, v in s.validated_data.items() if k != "pin"}
        tx = services.withdraw(actor=request.user, account=self.get_object(), **data)
        return tx_response(tx, request)

    @action(detail=True, methods=["get"])
    def statement(self, request, slug=None):
        qs = services.transactions_for_account(self.get_object())
        page = self.paginate_queryset(qs)
        return self.get_paginated_response(TransactionSerializer(page, many=True, context={"request": request}).data)


class AdminTransactionViewSet(BankingErrorMixin, mixins.ListModelMixin, mixins.RetrieveModelMixin,
                              mixins.DestroyModelMixin, viewsets.GenericViewSet):
    """
    Read everything. Completed transactions are IMMUTABLE (they back the ledger):
    the only 'edit' is a reversal. Only FAILED transactions (no ledger rows) can be deleted.
    """
    permission_classes = [IsBankAdmin]
    serializer_class = TransactionSerializer
    lookup_field = "slug"
    queryset = Transaction.objects.select_related("sender__user", "receiver__user", "reverses")

    def get_queryset(self):
        qs = super().get_queryset()
        p = self.request.query_params
        if p.get("type"):
            qs = qs.filter(type=p["type"].upper())
        if p.get("status"):
            qs = qs.filter(status=p["status"].upper())
        if p.get("account"):
            qs = qs.filter(Q(sender__account_number=p["account"]) | Q(receiver__account_number=p["account"]))
        if p.get("search"):
            qs = qs.filter(Q(reference__icontains=p["search"]) | Q(description__icontains=p["search"]))
        return qs

    def destroy(self, request, *args, **kwargs):
        tx = self.get_object()
        if tx.status != Transaction.Status.FAILED:
            return Response({"error": "immutable", "detail": "Only FAILED transactions can be deleted. "
                             "Use a reversal to undo a completed one."}, status=409)
        return delete_or_conflict(tx)

    @action(detail=False, methods=["post"], url_path="expire-stale")
    def expire_stale(self, request):
        """Reconciliation: fail transactions stuck in PENDING. Normally run by cron/Celery every minute."""
        return Response({"expired": services.expire_stale_pending()})


class AdminReversalViewSet(BankingErrorMixin, mixins.ListModelMixin, mixins.RetrieveModelMixin, viewsets.GenericViewSet):
    permission_classes = [IsBankAdmin]
    serializer_class = ReversalRequestSerializer
    lookup_field = "slug"
    queryset = ReversalRequest.objects.select_related("transaction__sender__user", "transaction__receiver__user", "requested_by")

    def get_queryset(self):
        qs = super().get_queryset()
        if self.request.query_params.get("status"):
            qs = qs.filter(status=self.request.query_params["status"].upper())
        return qs

    @action(detail=True, methods=["post"])
    def approve(self, request, slug=None):
        s = ReversalReviewSerializer(data=request.data)
        s.is_valid(raise_exception=True)
        rr, rev = services.approve_reversal(admin=request.user, reversal=self.get_object(), note=s.validated_data["note"])
        if rev.status != Transaction.Status.COMPLETED:
            return Response({"error": "reversal_failed", "detail": rev.failure_reason or "Reversal is still processing.",
                             "request_status": rr.status}, status=status.HTTP_422_UNPROCESSABLE_ENTITY)
        return Response(ReversalRequestSerializer(rr, context={"request": request}).data)

    @action(detail=True, methods=["post"])
    def reject(self, request, slug=None):
        s = ReversalReviewSerializer(data=request.data)
        s.is_valid(raise_exception=True)
        rr = services.reject_reversal(admin=request.user, reversal=self.get_object(), note=s.validated_data["note"])
        return Response(ReversalRequestSerializer(rr, context={"request": request}).data)


class AdminNotificationViewSet(BankingErrorMixin, viewsets.ModelViewSet):
    permission_classes = [IsBankAdmin]
    serializer_class = AdminNotificationSerializer
    lookup_field = "slug"
    queryset = Notification.objects.select_related("user").order_by("-created_at")

    @action(detail=False, methods=["post"])
    def broadcast(self, request):
        """Send one announcement to every active customer."""
        s = BroadcastSerializer(data=request.data)
        s.is_valid(raise_exception=True)
        users = User.objects.filter(role=User.Role.CUSTOMER, is_active=True)
        Notification.objects.bulk_create([Notification(user=u, kind=Notification.Kind.INFO, **s.validated_data) for u in users])
        return Response({"sent_to": users.count()}, status=status.HTTP_201_CREATED)
