from django.core.management.base import BaseCommand

from api import services
from api.models import User


class Command(BaseCommand):
    help = "Create demo users: 1 admin + 2 customers with money, so you can try the app immediately."

    def handle(self, *args, **opts):
        if User.objects.filter(username="admin").exists():
            self.stdout.write("Demo data already exists.")
            return
        services.register_user(username="admin", email="admin@pwanitrust.test", password="Admin@12345",
                               first_name="Pwani", last_name="Admin", role=User.Role.ADMIN)
        for username, first, last in [("amina", "Amina", "Hassan"), ("juma", "Juma", "Mwangi")]:
            user, account = services.register_user(
                username=username, email=f"{username}@pwanitrust.test", password="Customer@12345",
                first_name=first, last_name=last, phone="0700000000", pin="1234")
            services.deposit(actor=user, account=account, amount="10000.00", idempotency_key=f"seed-{username}-0001", description="Opening deposit")
            self.stdout.write(f"  {first} {last}: account {account.account_number}")
        self.stdout.write(self.style.SUCCESS("Done. admin / Admin@12345   amina or juma / Customer@12345   PIN 1234"))
