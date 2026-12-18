from datetime import UTC, date, datetime
from decimal import Decimal

import pytest

from etl import config
from etl.jobs import (
    FNB_MENU_COST_COLUMNS,
    GL_LINE_COLUMNS,
    HR_EMPLOYEE_COLUMNS,
    LAUNDRY_ORDER_COLUMNS,
    ODOO_JOBS,
    POS_LINE_COLUMNS,
    POS_PAYMENT_COLUMNS,
    PURCHASE_LINE_COLUMNS,
    RETAIL_LINE_COLUMNS,
    STOCK_MOVE_COLUMNS,
    STOCK_QUANT_COLUMNS,
    TPL_BILLING_COLUMNS,
    TPL_SNAPSHOT_COLUMNS,
    internal_group,
    retail_classify,
    transform_3pl_billing,
    transform_3pl_snapshot,
    transform_fnb_menu_cost,
    transform_fnb_tax,
    transform_gl_line,
    transform_hr_employee,
    transform_hr_name,
    transform_laundry_company,
    transform_laundry_order,
    transform_pos_line,
    transform_pos_payment,
    transform_purchase_line,
    transform_retail_line,
    transform_sales_line,
    transform_stock_move,
    transform_stock_quant,
)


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
        "debit": 0, "credit": "100.005", "balance": "-100.005", "tax_line_id": 3, "tax_ids": [4, 7],
        "write_date": datetime(2026, 12, 1),
    }  # fmt: skip
    out = transform_gl_line(r)
    assert len(out) == len(GL_LINE_COLUMNS)
    assert out[9] is None and out[12] == Decimal("100.01") and out[13] == Decimal("-100.01") and out[14] == 3
    assert out[15] == [4, 7]
    assert transform_gl_line({**r, "tax_ids": None})[15] == []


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


def test_pos_transforms():
    line = {
        "company_id": 2, "id": 11, "order_id": 4, "order_ref": "Kedai/0001", "date_order": datetime(2026, 12, 1, 5),
        "state": "paid", "product_id": 8, "qty": -1, "price_subtotal": "-25000", "price_subtotal_incl": "-27750",
        "total_cost": "9000.004", "write_date": datetime(2026, 12, 1, 6),
    }  # fmt: skip
    out = transform_pos_line(line)
    assert len(out) == len(POS_LINE_COLUMNS)
    assert out[7] == Decimal("-1.000") and out[9] == Decimal("-27750.00") and out[10] == Decimal("9000.00")
    pay = {
        "company_id": 2, "id": 3, "pos_order_id": 4, "payment_date": datetime(2026, 12, 1, 5), "state": "done",
        "payment_method_id": 6, "method_name": "QRIS (statis)", "method_type": "bank", "amount": "27750",
        "write_date": datetime(2026, 12, 1, 6),
    }  # fmt: skip
    out = transform_pos_payment(pay)
    assert len(out) == len(POS_PAYMENT_COLUMNS)
    assert out[6:9] == ["QRIS (statis)", "bank", Decimal("27750.00")]


def test_stock_transforms():
    quant = {
        "company_id": 3, "id": 9, "product_id": 8, "location_id": 5, "owned": False, "quantity": "12.5",
        "unit_cost": "1500.12345", "write_date": datetime(2026, 12, 1),
    }  # fmt: skip
    out = transform_stock_quant(quant)
    assert len(out) == len(STOCK_QUANT_COLUMNS)
    assert out[4] == 0 and out[6] == Decimal("1500.1235")
    move = {
        "company_id": 3, "id": 10, "date": datetime(2026, 12, 1), "product_id": 8, "product_qty": 2,
        "from_usage": "internal", "to_usage": "customer", "write_date": datetime(2026, 12, 1),
    }  # fmt: skip
    out = transform_stock_move(move)
    assert len(out) == len(STOCK_MOVE_COLUMNS) and out[5:7] == ["internal", "customer"]


def test_fnb_transforms():
    assert transform_fnb_tax({"id": 5, "company_id": 2, "athera_is_pbjt": True, "write_date": datetime(2026, 12, 1)})[
        :3
    ] == [5, 2, 1]
    menu = {
        "company_id": 2, "row_id": 1200002, "bom_id": 12, "product_tmpl_id": 30, "product_name": "Nasi goreng",
        "price": "25000", "cost": "8333.3333", "write_date": datetime(2026, 12, 1),
    }  # fmt: skip
    out = transform_fnb_menu_cost(menu)
    assert len(out) == len(FNB_MENU_COST_COLUMNS) and out[5:7] == [Decimal("25000.00"), Decimal("8333.33")]


@pytest.mark.parametrize(
    ("groups", "expected"),
    [
        (["l10n_id_tax_group_non_luxury_goods"], ("Normal", True)),
        (["l10n_id_tax_group_luxury_goods", "l10n_id_tax_group_stlg"], ("Normal", False)),
        (["default_tax_group"], ("Normal", False)),
        (["l10n_id_tax_group_0"], ("07", False)),
        (["l10n_id_tax_group_exempt"], ("08", False)),
        (["l10n_id_tax_group_vat_collector", "l10n_id_tax_group_non_luxury_goods"], ("", False)),
        ([], ("NoVAT", False)),
        (["some_other_group"], ("NoVAT", False)),
    ],
)
def test_retail_classify(groups, expected):
    assert retail_classify(groups) == expected


def test_retail_line_transform():
    r = {
        "company_id": 4, "id": 21, "order_id": 9, "order_ref": "Toko/0001", "date_order": datetime(2026, 12, 1, 3),
        "state": "paid", "config_id": 2, "shop": "Kasir 1", "invoiced": False,
        "tax_groups": ["l10n_id_tax_group_non_luxury_goods"], "stlg_rate": 0, "is_service": True,
        "is_discount": True, "goods_taxes": True, "price_subtotal": "-5000", "price_subtotal_incl": "-5550",
        "write_date": datetime(2026, 12, 1, 4),
    }  # fmt: skip
    out = transform_retail_line(r)
    assert len(out) == len(RETAIL_LINE_COLUMNS)
    assert out[8:12] == [0, "Normal", "A", 1]  # discount line follows the goods it discounts
    assert out[13:15] == [Decimal("-5000.00"), Decimal("-550.00")]
    assert transform_retail_line({**r, "is_discount": False})[10] == "B"


def test_3pl_transforms():
    billing = {
        "id": 3, "company_id": 5, "contract_id": 2, "contract_name": "KTR/001", "partner_id": 40,
        "date_from": date(2026, 11, 1), "date_to": date(2026, 11, 30), "invoice_name": None, "invoice_state": None,
        "amount_untaxed": None, "write_date": datetime(2026, 12, 1, 4),
    }  # fmt: skip
    out = transform_3pl_billing(billing)
    assert len(out) == len(TPL_BILLING_COLUMNS)
    assert out[7:10] == ["", "", Decimal("0.00")]  # invoice deleted: billing kept, left out by the view
    snap = {
        "id": 9, "company_id": 5, "contract_id": 2, "partner_id": 40, "date": date(2026, 11, 2), "pallets": 4,
        "volume": 1.2345, "locations": None, "write_date": datetime(2026, 11, 2, 17),
    }  # fmt: skip
    out = transform_3pl_snapshot(snap)
    assert len(out) == len(TPL_SNAPSHOT_COLUMNS) and out[5:8] == [4, Decimal("1.235"), 0]


def test_laundry_transforms():
    r = {
        "id": 7, "company_id": 6, "name": "LDR/0007", "partner_id": 50, "service_level": "Express",
        "state": "received", "date_received": datetime(2026, 12, 1, 2), "date_promised": datetime(2026, 12, 1, 8),
        "date_ready": None, "date_done": None, "weight_kg": 3.456, "item_count": None,
        "write_date": datetime(2026, 12, 1, 2),
    }  # fmt: skip
    out = transform_laundry_order(r)
    assert len(out) == len(LAUNDRY_ORDER_COLUMNS)
    assert out[7] == datetime(2026, 12, 1, 8, tzinfo=UTC) and out[8:10] == [None, None]
    assert out[10:12] == [Decimal("3.46"), 0]
    company = {"id": 6, "athera_laundry_unclaimed_days": 10, "write_date": datetime(2026, 12, 1)}
    assert transform_laundry_company(company)[:2] == [6, 10]


def test_purchase_line_transform():
    r = {
        "id": 11, "company_id": 1, "order_id": 4, "order_ref": "P00004", "partner_id": 9, "state": "purchase",
        "date_order": datetime(2026, 12, 1, 2), "date_approve": None, "order_date_planned": datetime(2026, 12, 5),
        "product_id": 30, "product_qty": 10, "qty_received": 4, "qty_invoiced": 0, "price_subtotal": 100,
        "currency_rate": 0.0000625, "currency": "USD", "open_receipt": True, "write_date": datetime(2026, 12, 1, 3),
    }  # fmt: skip
    out = transform_purchase_line(r)
    assert len(out) == len(PURCHASE_LINE_COLUMNS)
    assert out[7] is None and out[13:17] == [Decimal("100.00"), Decimal("1600000.00"), "USD", 1]
    assert transform_purchase_line({**r, "currency_rate": None})[14] == Decimal("100.00")


def test_hr_transforms():
    r = {
        "id": 5, "company_id": 1, "department_id": None, "job_id": 3, "active": True,
        "date_joined": date(2025, 3, 1), "date_left": None, "write_date": datetime(2026, 12, 1, 3),
    }  # fmt: skip
    out = transform_hr_employee(r)
    assert len(out) == len(HR_EMPLOYEE_COLUMNS)
    assert out[:7] == [1, 5, 0, 3, 1, date(2025, 3, 1), None]
    assert transform_hr_employee({**r, "active": False, "date_left": date(2026, 1, 31)})[4:7] == [
        0, date(2025, 3, 1), date(2026, 1, 31)]  # fmt: skip
    # A departure before the current join date belongs to an earlier employment (re-hire): not a leaver.
    assert transform_hr_employee({**r, "date_left": date(2024, 6, 30)})[6] is None
    name = {"id": 2, "company_id": None, "name": "Dapur", "write_date": datetime(2026, 12, 1)}
    assert transform_hr_name(name)[:3] == [2, 0, "Dapur"]
