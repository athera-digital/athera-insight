#!/usr/bin/env bash
# Fills the demo tenant's Odoo database with sample sales so the Insight dashboards have something to show.
# Run as root once (a marker parameter makes re-runs a no-op):
#   sudo deploy/insight/demo-seed.sh [compose dir] [db]     default /srv/athera/odoo-saas/shared demo_prod
# Installs Sales + Invoicing, then creates fictional customers, vendors and products, ~30 confirmed orders over the
# last 6 months, invoices (most paid, some open across the aging buckets) and a few vendor bills. Only for demo_prod.
# Afterwards re-run `sudo deploy/insight/install.sh demo=demo_prod`: insight_ro only gets SELECT on tables that
# existed when install.sh ran, so tables of newly installed modules need the grants again (same after any new module).
set -euo pipefail

[[ $EUID -eq 0 ]] || { echo "run as root" >&2; exit 1; }
dir=${1:-/srv/athera/odoo-saas/shared} db=${2:-demo_prod}
[[ $db == demo_prod && -f $dir/compose.yaml ]] || { echo "only for the demo database demo_prod" >&2; exit 64; }

cd "$dir"
# Inside the running container (see odoo-sso.sh); /entrypoint.sh supplies the DB credentials.
docker compose exec -T odoo /entrypoint.sh odoo -d "$db" -i sale_management,account --stop-after-init --no-http \
  --log-level=warn
docker compose exec -T odoo /entrypoint.sh odoo shell -d "$db" --no-http --log-level=warn <<'PY'
import random
from datetime import date, datetime, time, timedelta

params = env["ir.config_parameter"].sudo()
if params.get_str("athera_insight.demo_seeded"):
    print("demo-seed: already done on", params.get_str("athera_insight.demo_seeded"))
else:
    env = env(context=dict(env.context, tracking_disable=True, mail_create_nolog=True, mail_notrack=True))
    rnd = random.Random(20261208)
    today = date.today()
    Partner, Product = env["res.partner"], env["product.product"]

    customers = Partner.create([{"name": n, "is_company": True, "customer_rank": 1} for n in (
        "PT Sinar Nusantara (demo)", "CV Mitra Sejahtera (demo)", "PT Bumi Lestari (demo)",
        "PT Cahaya Abadi (demo)", "CV Karya Mandiri (demo)", "PT Samudra Jaya (demo)",
        "Toko Berkah (demo)", "PT Delta Prima (demo)")])
    vendors = Partner.create([{"name": n, "is_company": True, "supplier_rank": 1} for n in (
        "PT Sewa Ruang (demo)", "PT Listrik Kita (demo)", "CV Logistik Cepat (demo)")])
    categs = {n: env["product.category"].create({"name": n}) for n in ("Hardware", "Software", "Services")}
    products = Product.create([
        {"name": n, "categ_id": categs[c].id, "list_price": p, "type": "consu" if c == "Hardware" else "service"}
        for n, c, p in (
            ("Laptop Pro 14 (demo)", "Hardware", 18_500_000), ("Monitor 27 (demo)", "Hardware", 4_200_000),
            ("Office Suite License (demo)", "Software", 2_400_000), ("ERP User License (demo)", "Software", 1_500_000),
            ("Implementation Day (demo)", "Services", 3_500_000), ("Support Plan (demo)", "Services", 6_000_000))])

    orders = invoices = paid = bills = 0
    for i in range(30):
        day = today - timedelta(days=rnd.randint(1, 180))
        lines = [(0, 0, {"product_id": p.id, "product_uom_qty": rnd.randint(1, 5)})
                 for p in rnd.sample(list(products), rnd.randint(1, 3))]
        so = env["sale.order"].create({"partner_id": rnd.choice(customers).id, "order_line": lines})
        so.action_confirm()
        so.date_order = datetime.combine(day, time(9))  # action_confirm stamps now
        orders += 1
        if i % 5 == 4:
            continue  # confirmed, not invoiced yet
        move = so._create_invoices()
        move.invoice_date = day + timedelta(days=1)
        move.action_post()
        invoices += 1
        if day < today - timedelta(days=45) or i % 3 == 0:
            env["account.payment.register"].with_context(active_model="account.move", active_ids=move.ids).create(
                {"payment_date": min(day + timedelta(days=rnd.randint(7, 30)), today)}).action_create_payments()
            paid += 1

    for i in range(6):
        day = today - timedelta(days=rnd.randint(1, 120))
        bill = env["account.move"].create({
            "move_type": "in_invoice", "partner_id": vendors[i % 3].id, "invoice_date": day,
            "invoice_line_ids": [(0, 0, {"name": ("Sewa kantor", "Listrik", "Pengiriman")[i % 3],
                                         "quantity": 1, "price_unit": rnd.randint(2, 12) * 500_000})]})
        bill.action_post()
        bills += 1

    params.set_str("athera_insight.demo_seeded", today.isoformat())
    env.cr.commit()
    print(f"demo-seed: orders={orders} invoices={invoices} paid={paid} bills={bills}")
PY
