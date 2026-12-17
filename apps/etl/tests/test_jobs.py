from datetime import UTC, date, datetime
from decimal import Decimal

import pytest

from etl import config
from etl.jobs import ODOO_JOBS, internal_group, transform_gl_line, transform_sales_line


def test_every_job_follows_the_sql_contract():
    for job in ODOO_JOBS:
        for token in ("%(cursor_ts)s", "%(cursor_id)s", "%(limit)s", "_cursor_ts", "_cursor_id", "ORDER BY"):
            assert token in job.sql, (job.name, token)


@pytest.mark.parametrize(
    ("account_type", "group"),
    [
        ("asset_receivable", "asset"),
        ("expense_direct_cost", "expense"),
        ("income_other", "income"),
        ("equity_unaffected", "equity"),
        ("off_balance", "off"),
    ],
)
def test_internal_group(account_type, group):
    assert internal_group(account_type) == group


def test_sales_line_transform_rounds_and_keeps_note_lines():
    r = {
        "company_id": 1, "id": 7, "order_id": 3, "order_ref": "S0003", "date_order": datetime(2026, 12, 1, 3),
        "state": "sale", "partner_id": 9, "salesperson": "Ani", "product_id": None, "product_uom_qty": 2,
        "qty_invoiced": 0, "price_unit": 1234.5678, "discount": 0, "price_subtotal": 2469.14, "price_tax": 0,
        "price_total": 2469.14, "currency": "IDR", "write_date": datetime(2026, 12, 1, 4),
    }  # fmt: skip
    out = transform_sales_line(r)
    assert out[4] == datetime(2026, 12, 1, 3, tzinfo=UTC)
    assert out[8] is None
    assert out[11] == Decimal("1234.57")


def test_gl_line_transform():
    r = {
        "company_id": 1, "id": 5, "move_id": 2, "move_name": "INV/1", "move_ref": "", "move_type": "out_invoice",
        "parent_state": "posted", "journal_id": 1, "account_id": 4, "partner_id": None, "date": date(2026, 12, 1),
        "debit": 0, "credit": "100.005", "balance": "-100.005", "tax_line_id": 3, "write_date": datetime(2026, 12, 1),
    }  # fmt: skip
    out = transform_gl_line(r)
    assert out[9] is None and out[12] == Decimal("100.01") and out[13] == Decimal("-100.01") and out[14] == 3


def test_config_tenants():
    s = config.load(
        {
            "ETL_TENANTS": "athera, demo",
            "ETL_ATHERA_DSN": "postgresql://a",
            "ETL_DEMO_DSN": "x",
            "ETL_ATHERA_NAME": "Athera ERP",
        }
    )
    assert [(t.slug, t.name) for t in s.tenants] == [("athera", "Athera ERP"), ("demo", "demo")]
    with pytest.raises(ValueError, match="ETL_DEMO_DSN"):
        config.load({"ETL_TENANTS": "demo"})
    with pytest.raises(ValueError, match="invalid tenant"):
        config.load({"ETL_TENANTS": "Bad-Slug"})
