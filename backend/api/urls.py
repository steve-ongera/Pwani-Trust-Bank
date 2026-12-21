"""
api/urls.py   (mounted in the project's urls.py as:  path("api/v1/", include("api.urls")) )

Customer:
  POST   auth/register/  auth/login/  auth/refresh/  auth/logout/      GET auth/me/
  GET    dashboard/            GET account/
  GET    accounts/lookup/<12-digit number>/        -> name of the account holder
  POST   transactions/deposit/ | withdraw/ | transfer/
  GET    transactions/by-key/<idempotency_key>/    -> "did it go through?"
  GET    transactions/   transactions/<slug>/
  POST   reversals/  (GET list/detail)
  GET    notifications/  notifications/unread-count/   POST notifications/mark-all-read/  notifications/<slug>/read/

Admin (role=ADMIN):
  admin/dashboard/
  admin/users/            full CRUD         (lookup by slug)
  admin/accounts/         list/get/update/delete + POST <slug>/deposit/ <slug>/withdraw/  GET <slug>/statement/
  admin/transactions/     list/get/delete(FAILED only) + POST expire-stale/
  admin/reversals/        list/get + POST <slug>/approve/ <slug>/reject/
  admin/notifications/    full CRUD + POST broadcast/
"""
from django.urls import include, path
from rest_framework.routers import DefaultRouter
from rest_framework_simplejwt.views import TokenRefreshView

from . import views

router = DefaultRouter()
# customer
router.register("transactions", views.CustomerTransactionViewSet, basename="transaction")
router.register("reversals", views.CustomerReversalViewSet, basename="reversal")
router.register("notifications", views.NotificationViewSet, basename="notification")
# admin
router.register("admin/users", views.AdminUserViewSet, basename="admin-user")
router.register("admin/accounts", views.AdminAccountViewSet, basename="admin-account")
router.register("admin/transactions", views.AdminTransactionViewSet, basename="admin-transaction")
router.register("admin/reversals", views.AdminReversalViewSet, basename="admin-reversal")
router.register("admin/notifications", views.AdminNotificationViewSet, basename="admin-notification")

urlpatterns = [
    # auth
    path("auth/register/", views.RegisterView.as_view(), name="register"),
    path("auth/login/", views.LoginView.as_view(), name="login"),
    path("auth/refresh/", TokenRefreshView.as_view(), name="token-refresh"),
    path("auth/logout/", views.LogoutView.as_view(), name="logout"),
    path("auth/me/", views.MeView.as_view(), name="me"),

    # customer
    path("dashboard/", views.DashboardView.as_view(), name="dashboard"),
    path("account/", views.MyAccountView.as_view(), name="my-account"),
    path("accounts/lookup/<str:account_number>/", views.AccountLookupView.as_view(), name="account-lookup"),

    # money movement (declared BEFORE the router so 'deposit' is not mistaken for a slug)
    path("transactions/deposit/", views.DepositView.as_view(), name="deposit"),
    path("transactions/withdraw/", views.WithdrawView.as_view(), name="withdraw"),
    path("transactions/transfer/", views.TransferView.as_view(), name="transfer"),
    path("transactions/by-key/<str:key>/", views.TransactionByKeyView.as_view(), name="transaction-by-key"),

    # admin
    path("admin/dashboard/", views.AdminDashboardView.as_view(), name="admin-dashboard"),

    path("", include(router.urls)),
]
