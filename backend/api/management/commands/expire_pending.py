from django.core.management.base import BaseCommand

from api import services


class Command(BaseCommand):
    help = "Reconciliation: mark transactions stuck in PENDING as FAILED. Run every minute via cron."

    def handle(self, *args, **opts):
        self.stdout.write(f"{services.expire_stale_pending()} stuck transaction(s) marked failed.")
