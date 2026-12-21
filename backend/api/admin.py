from django.contrib import admin
from django.contrib.auth.admin import UserAdmin

from .models import Account, LedgerEntry, Notification, ReversalRequest, Transaction, User

admin.site.register(User, UserAdmin)


@admin.register(Account)
class AccountAdmin(admin.ModelAdmin):
    list_display = ("account_number", "user", "balance", "status")
    readonly_fields = ("balance",)  # money moves only through services.py


@admin.register(Transaction)
class TransactionAdmin(admin.ModelAdmin):
    list_display = ("reference", "type", "status", "amount", "sender", "receiver", "created_at")
    list_filter = ("type", "status")
    search_fields = ("reference",)


@admin.register(LedgerEntry)
class LedgerAdmin(admin.ModelAdmin):
    list_display = ("transaction", "account", "direction", "amount", "balance_after", "created_at")


admin.site.register(ReversalRequest)
admin.site.register(Notification)
