"""Odoo 20 → mart jobs. Column names checked against an Odoo 20.0 CE database (sale_management + account,
information_schema, 2026-12-08).

SQL contract: parameters %(cursor_ts)s, %(cursor_id)s, %(limit)s; returns `_cursor_ts` (timestamp) and
`_cursor_id` (int) and is ordered by them. A transform returns the target row without `tenant` (the runner adds it).
Facts whose state lives on the header (sale order, journal entry) get a second job with the header's write_date as
cursor: confirming or posting writes the header, not necessarily the lines. Both write `write_date` =
GREATEST(line, header), so ReplacingMergeTree keeps the newest.
"""

from collections.abc import Callable, Sequence
from dataclasses import dataclass
from decimal import ROUND_HALF_UP, Decimal
from typing import Any

from etl.cursor import to_utc

Row = dict[str, Any]


@dataclass(frozen=True)
class Job:
    name: str
    sql: str
    table: str
    columns: Sequence[str]
    transform: Callable[[Row], list[Any]]


def _keyset(ts: str, id_: str) -> str:
    return (
        f"{ts} >= %(cursor_ts)s AND ({ts}, {id_}) > (%(cursor_ts)s, %(cursor_id)s)\n"
        f"ORDER BY {ts}, {id_}\nLIMIT %(limit)s"
    )


def _tr(column: str) -> str:
    """Translated jsonb field (Odoo stores names per language)."""
    return f"COALESCE({column} ->> 'id_ID', {column} ->> 'en_US', '')"


def _dec(value: Any, places: int) -> Decimal:
    return Decimal(str(value if value is not None else 0)).quantize(Decimal(1).scaleb(-places), ROUND_HALF_UP)


def _id(value: Any) -> int | None:
    return int(value) if value is not None else None


# --- dimensions -----------------------------------------------------------------------------------------------

SQL_COMPANIES = f"""
SELECT c.id, c.name, COALESCE(cur.name, '') AS currency, c.write_date,
       c.write_date AS _cursor_ts, c.id AS _cursor_id
FROM res_company c
LEFT JOIN res_currency cur ON cur.id = c.currency_id
WHERE {_keyset("c.write_date", "c.id")}
"""


def transform_company(r: Row) -> list[Any]:
    return [int(r["id"]), str(r["name"] or ""), r["currency"], to_utc(r["write_date"])]


SQL_PARTNERS = f"""
SELECT p.id, COALESCE(p.name, '') AS name, p.is_company, COALESCE(p.city, '') AS city,
       COALESCE(co.code, '') AS country, p.write_date,
       p.write_date AS _cursor_ts, p.id AS _cursor_id
FROM res_partner p
LEFT JOIN res_country co ON co.id = p.country_id
WHERE {_keyset("p.write_date", "p.id")}
"""


def transform_partner(r: Row) -> list[Any]:
    return [int(r["id"]), r["name"], 1 if r["is_company"] else 0, r["city"], r["country"], to_utc(r["write_date"])]


# Small dimension: one cursor over GREATEST(variant, template) is fine without an index.
_PRODUCT_TS = "GREATEST(p.write_date, t.write_date)"
SQL_PRODUCTS = f"""
SELECT p.id, p.product_tmpl_id, COALESCE(p.default_code, t.default_code, '') AS default_code,
       {_tr("t.name")} AS name, {_tr("cat.name")} AS category, t.type, p.active AND t.active AS active,
       {_PRODUCT_TS} AS write_date, {_PRODUCT_TS} AS _cursor_ts, p.id AS _cursor_id
FROM product_product p
JOIN product_template t ON t.id = p.product_tmpl_id
LEFT JOIN product_category cat ON cat.id = t.categ_id
WHERE {_keyset(_PRODUCT_TS, "p.id")}
"""


def transform_product(r: Row) -> list[Any]:
    return [
        int(r["id"]),
        int(r["product_tmpl_id"]),
        r["default_code"],
        r["name"],
        r["category"],
        str(r["type"] or ""),
        1 if r["active"] else 0,
        to_utc(r["write_date"]),
    ]


# Odoo 18+: no company_id on accounts; code_store = {"<root company id>": code}. The mart keeps one code per
# account: the lowest company id's.
SQL_GL_ACCOUNTS = f"""
SELECT a.id, COALESCE((SELECT value FROM jsonb_each_text(a.code_store) ORDER BY key::int LIMIT 1), '') AS code,
       {_tr("a.name")} AS name, a.account_type, a.active, a.write_date,
       a.write_date AS _cursor_ts, a.id AS _cursor_id
FROM account_account a
WHERE {_keyset("a.write_date", "a.id")}
"""


def internal_group(account_type: str) -> str:
    """Odoo account_type (asset_receivable, expense_direct_cost, off_balance, …) → schema internal_group."""
    if account_type == "off_balance":
        return "off"
    prefix = account_type.split("_", 1)[0]
    return prefix if prefix in {"asset", "liability", "equity", "income", "expense"} else "off"


def transform_gl_account(r: Row) -> list[Any]:
    account_type = str(r["account_type"] or "")
    return [
        int(r["id"]),
        r["code"],
        r["name"],
        account_type,
        internal_group(account_type),
        1 if r["active"] else 0,
        to_utc(r["write_date"]),
    ]


# --- facts ----------------------------------------------------------------------------------------------------

_SALES_SELECT = """
SELECT l.id, l.company_id, l.order_id, o.name AS order_ref, o.date_order, o.state, o.partner_id,
       COALESCE(up.name, '') AS salesperson, l.product_id, l.product_uom_qty, l.qty_invoiced, l.price_unit,
       l.discount, l.price_subtotal, l.price_tax, l.price_total, COALESCE(cur.name, '') AS currency,
       GREATEST(l.write_date, o.write_date) AS write_date,
       {ts} AS _cursor_ts, l.id AS _cursor_id
FROM sale_order_line l
JOIN sale_order o ON o.id = l.order_id
LEFT JOIN res_users u ON u.id = o.user_id
LEFT JOIN res_partner up ON up.id = u.partner_id
LEFT JOIN res_currency cur ON cur.id = l.currency_id
WHERE {where}
"""
SQL_SALES_LINES = _SALES_SELECT.format(ts="l.write_date", where=_keyset("l.write_date", "l.id"))
SQL_SALES_LINES_BY_ORDER = _SALES_SELECT.format(ts="o.write_date", where=_keyset("o.write_date", "l.id"))


def transform_sales_line(r: Row) -> list[Any]:
    return [
        int(r["company_id"]),
        int(r["id"]),
        int(r["order_id"]),
        str(r["order_ref"] or ""),
        to_utc(r["date_order"]),
        str(r["state"] or ""),
        int(r["partner_id"]),
        r["salesperson"],
        _id(r["product_id"]),
        _dec(r["product_uom_qty"], 3),
        _dec(r["qty_invoiced"], 3),
        _dec(r["price_unit"], 2),
        _dec(r["discount"], 2),
        _dec(r["price_subtotal"], 2),
        _dec(r["price_tax"], 2),
        _dec(r["price_total"], 2),
        r["currency"],
        to_utc(r["write_date"]),
    ]


# *_signed amounts are in company currency and negative for refunds/vendor bills' opposite side.
SQL_INVOICES = f"""
SELECT m.id, m.company_id, COALESCE(m.name, '') AS name, m.move_type, m.state,
       COALESCE(m.payment_state, '') AS payment_state, COALESCE(m.commercial_partner_id, m.partner_id) AS partner_id,
       m.invoice_date, m.invoice_date_due, m.amount_untaxed_signed, m.amount_tax_signed, m.amount_total_signed,
       m.amount_residual_signed, COALESCE(cur.name, '') AS currency, m.write_date,
       m.write_date AS _cursor_ts, m.id AS _cursor_id
FROM account_move m
JOIN res_company c ON c.id = m.company_id
LEFT JOIN res_currency cur ON cur.id = c.currency_id
WHERE m.move_type IN ('out_invoice', 'out_refund', 'in_invoice', 'in_refund')
  AND {_keyset("m.write_date", "m.id")}
"""


def transform_invoice(r: Row) -> list[Any]:
    return [
        int(r["company_id"]),
        int(r["id"]),
        r["name"],
        r["move_type"],
        r["state"],
        r["payment_state"],
        int(r["partner_id"] or 0),
        r["invoice_date"],
        r["invoice_date_due"],
        _dec(r["amount_untaxed_signed"], 2),
        _dec(r["amount_tax_signed"], 2),
        _dec(r["amount_total_signed"], 2),
        _dec(r["amount_residual_signed"], 2),
        r["currency"],
        to_utc(r["write_date"]),
    ]


_GL_SELECT = """
SELECT l.id, l.company_id, l.move_id, COALESCE(m.name, '') AS move_name, COALESCE(m.ref, '') AS move_ref,
       m.move_type, l.parent_state, l.journal_id, l.account_id, l.partner_id, l.date, l.debit, l.credit, l.balance,
       l.tax_line_id,
       GREATEST(l.write_date, m.write_date) AS write_date,
       {ts} AS _cursor_ts, l.id AS _cursor_id
FROM account_move_line l
JOIN account_move m ON m.id = l.move_id
WHERE l.account_id IS NOT NULL
  AND {where}
"""
SQL_GL_LINES = _GL_SELECT.format(ts="l.write_date", where=_keyset("l.write_date", "l.id"))
SQL_GL_LINES_BY_MOVE = _GL_SELECT.format(ts="m.write_date", where=_keyset("m.write_date", "l.id"))


def transform_gl_line(r: Row) -> list[Any]:
    return [
        int(r["company_id"]),
        int(r["id"]),
        int(r["move_id"]),
        r["move_name"],
        r["move_ref"],
        str(r["move_type"] or ""),
        str(r["parent_state"] or ""),
        int(r["journal_id"]),
        int(r["account_id"]),
        _id(r["partner_id"]),
        r["date"],
        _dec(r["debit"], 2),
        _dec(r["credit"], 2),
        _dec(r["balance"], 2),
        _id(r["tax_line_id"]),
        to_utc(r["write_date"]),
    ]


SQL_TAXES = f"""
SELECT t.id, t.company_id, {_tr("t.name")} AS name, t.type_tax_use, t.amount, t.write_date,
       t.write_date AS _cursor_ts, t.id AS _cursor_id
FROM account_tax t
WHERE {_keyset("t.write_date", "t.id")}
"""


def transform_tax(r: Row) -> list[Any]:
    return [
        int(r["id"]),
        int(r["company_id"]),
        r["name"],
        str(r["type_tax_use"] or ""),
        _dec(r["amount"], 4),
        to_utc(r["write_date"]),
    ]


# --- operation (Phase 4.4a): Point of Sale, stock -------------------------------------------------------------
# Same two-cursor pattern as sales: paying or posting an order writes the header, not necessarily lines/payments.

_POS_LINE_SELECT = """
SELECT l.id, o.company_id, l.order_id, COALESCE(o.name, '') AS order_ref, o.date_order, o.state, l.product_id,
       l.qty, l.price_subtotal, l.price_subtotal_incl, l.total_cost,
       GREATEST(l.write_date, o.write_date) AS write_date,
       {ts} AS _cursor_ts, l.id AS _cursor_id
FROM pos_order_line l
JOIN pos_order o ON o.id = l.order_id
WHERE {where}
"""
SQL_POS_LINES = _POS_LINE_SELECT.format(ts="l.write_date", where=_keyset("l.write_date", "l.id"))
SQL_POS_LINES_BY_ORDER = _POS_LINE_SELECT.format(ts="o.write_date", where=_keyset("o.write_date", "l.id"))


def transform_pos_line(r: Row) -> list[Any]:
    return [
        int(r["company_id"]),
        int(r["id"]),
        int(r["order_id"]),
        r["order_ref"],
        to_utc(r["date_order"]),
        str(r["state"] or ""),
        int(r["product_id"]),
        _dec(r["qty"], 3),
        _dec(r["price_subtotal"], 2),
        _dec(r["price_subtotal_incl"], 2),
        _dec(r["total_cost"], 2),
        to_utc(r["write_date"]),
    ]


_POS_PAYMENT_SELECT = f"""
SELECT p.id, o.company_id, p.pos_order_id, p.payment_date, o.state, p.payment_method_id,
       {_tr("m.name")} AS method_name, m.type AS method_type, p.amount,
       GREATEST(p.write_date, o.write_date) AS write_date,
       {{ts}} AS _cursor_ts, p.id AS _cursor_id
FROM pos_payment p
JOIN pos_order o ON o.id = p.pos_order_id
JOIN pos_payment_method m ON m.id = p.payment_method_id
WHERE {{where}}
"""
SQL_POS_PAYMENTS = _POS_PAYMENT_SELECT.format(ts="p.write_date", where=_keyset("p.write_date", "p.id"))
SQL_POS_PAYMENTS_BY_ORDER = _POS_PAYMENT_SELECT.format(ts="o.write_date", where=_keyset("o.write_date", "p.id"))


def transform_pos_payment(r: Row) -> list[Any]:
    return [
        int(r["company_id"]),
        int(r["id"]),
        int(r["pos_order_id"]),
        to_utc(r["payment_date"]),
        str(r["state"] or ""),
        int(r["payment_method_id"]),
        r["method_name"],
        str(r["method_type"] or ""),
        _dec(r["amount"], 2),
        to_utc(r["write_date"]),
    ]


# standard_price is company-dependent (jsonb {"<company id>": cost}). A cost change writes the product, so the cursor
# also follows the product's write_date. Valued locations as in Odoo: internal and transit.
_QUANT_TS = "GREATEST(q.write_date, p.write_date)"
_QUANT_FROM = """
FROM stock_quant q
JOIN stock_location loc ON loc.id = q.location_id
JOIN product_product p ON p.id = q.product_id
LEFT JOIN res_company c ON c.id = q.company_id
WHERE q.company_id IS NOT NULL AND loc.usage IN ('internal', 'transit')
"""
SQL_STOCK_QUANTS = f"""
SELECT q.id, q.company_id, q.product_id, q.location_id,
       (q.owner_id IS NULL OR q.owner_id = c.partner_id) AS owned, q.quantity,
       COALESCE((p.standard_price ->> q.company_id::text)::numeric, 0) AS unit_cost,
       {_QUANT_TS} AS write_date, {_QUANT_TS} AS _cursor_ts, q.id AS _cursor_id
{_QUANT_FROM}  AND {_keyset(_QUANT_TS, "q.id")}
"""


def transform_stock_quant(r: Row) -> list[Any]:
    return [
        int(r["company_id"]),
        int(r["id"]),
        int(r["product_id"]),
        int(r["location_id"]),
        1 if r["owned"] else 0,
        _dec(r["quantity"], 3),
        _dec(r["unit_cost"], 4),
        to_utc(r["write_date"]),
    ]


SQL_STOCK_MOVES = f"""
SELECT m.id, m.company_id, m.date, m.product_id, m.product_qty, src.usage AS from_usage, dst.usage AS to_usage,
       m.write_date, m.write_date AS _cursor_ts, m.id AS _cursor_id
FROM stock_move m
JOIN stock_location src ON src.id = m.location_id
JOIN stock_location dst ON dst.id = m.location_dest_id
WHERE m.state = 'done'
  AND {_keyset("m.write_date", "m.id")}
"""


def transform_stock_move(r: Row) -> list[Any]:
    return [
        int(r["company_id"]),
        int(r["id"]),
        to_utc(r["date"]),
        int(r["product_id"]),
        _dec(r["product_qty"], 3),
        str(r["from_usage"] or ""),
        str(r["to_usage"] or ""),
        to_utc(r["write_date"]),
    ]


COMPANY_COLUMNS = ("company_id", "name", "currency", "write_date")
PARTNER_COLUMNS = ("partner_id", "name", "is_company", "city", "country", "write_date")
PRODUCT_COLUMNS = (
    "product_id",
    "template_id",
    "default_code",
    "name",
    "category",
    "product_type",
    "active",
    "write_date",
)
GL_ACCOUNT_COLUMNS = ("account_id", "code", "name", "account_type", "internal_group", "active", "write_date")
SALES_COLUMNS = (
    "company_id",
    "line_id",
    "order_id",
    "order_ref",
    "order_date",
    "state",
    "partner_id",
    "salesperson",
    "product_id",
    "qty",
    "qty_invoiced",
    "price_unit",
    "discount_pct",
    "subtotal",
    "tax_amount",
    "total",
    "currency",
    "write_date",
)
INVOICE_COLUMNS = (
    "company_id",
    "move_id",
    "name",
    "move_type",
    "state",
    "payment_state",
    "partner_id",
    "invoice_date",
    "invoice_date_due",
    "amount_untaxed",
    "amount_tax",
    "amount_total",
    "amount_residual",
    "currency",
    "write_date",
)
GL_LINE_COLUMNS = (
    "company_id",
    "line_id",
    "move_id",
    "move_name",
    "move_ref",
    "move_type",
    "parent_state",
    "journal_id",
    "account_id",
    "partner_id",
    "date",
    "debit",
    "credit",
    "balance",
    "tax_line_id",
    "write_date",
)
TAX_COLUMNS = ("tax_id", "company_id", "name", "type_tax_use", "amount", "write_date")
POS_LINE_COLUMNS = (
    "company_id",
    "line_id",
    "order_id",
    "order_ref",
    "order_date",
    "state",
    "product_id",
    "qty",
    "subtotal",
    "total",
    "total_cost",
    "write_date",
)
POS_PAYMENT_COLUMNS = (
    "company_id",
    "payment_id",
    "order_id",
    "payment_date",
    "state",
    "method_id",
    "method_name",
    "method_type",
    "amount",
    "write_date",
)
STOCK_QUANT_COLUMNS = (
    "company_id",
    "quant_id",
    "product_id",
    "location_id",
    "owned",
    "quantity",
    "unit_cost",
    "write_date",
)
STOCK_MOVE_COLUMNS = ("company_id", "move_id", "date", "product_id", "qty", "from_usage", "to_usage", "write_date")

ODOO_JOBS = (
    Job("companies", SQL_COMPANIES, "dim_company", COMPANY_COLUMNS, transform_company),
    Job("partners", SQL_PARTNERS, "dim_partner", PARTNER_COLUMNS, transform_partner),
    Job("products", SQL_PRODUCTS, "dim_product", PRODUCT_COLUMNS, transform_product),
    Job("gl_accounts", SQL_GL_ACCOUNTS, "dim_gl_account", GL_ACCOUNT_COLUMNS, transform_gl_account),
    Job("sales_lines", SQL_SALES_LINES, "fact_sales_line", SALES_COLUMNS, transform_sales_line),
    Job("sales_lines_by_order", SQL_SALES_LINES_BY_ORDER, "fact_sales_line", SALES_COLUMNS, transform_sales_line),
    Job("invoices", SQL_INVOICES, "fact_invoice", INVOICE_COLUMNS, transform_invoice),
    Job("taxes", SQL_TAXES, "dim_tax", TAX_COLUMNS, transform_tax),
    # "_v2": new names start without a watermark, so the first pass reloads every journal item with move_ref and
    # tax_line_id (03-finance.sql); same write_date, so the reloaded row replaces the old one under FINAL.
    Job("gl_lines_v2", SQL_GL_LINES, "fact_gl_line", GL_LINE_COLUMNS, transform_gl_line),
    Job("gl_lines_by_move_v2", SQL_GL_LINES_BY_MOVE, "fact_gl_line", GL_LINE_COLUMNS, transform_gl_line),
    # Skipped (not failed) where point_of_sale / stock is not installed.
    Job("pos_lines", SQL_POS_LINES, "fact_pos_line", POS_LINE_COLUMNS, transform_pos_line),
    Job("pos_lines_by_order", SQL_POS_LINES_BY_ORDER, "fact_pos_line", POS_LINE_COLUMNS, transform_pos_line),
    Job("pos_payments", SQL_POS_PAYMENTS, "fact_pos_payment", POS_PAYMENT_COLUMNS, transform_pos_payment),
    Job(
        "pos_payments_by_order",
        SQL_POS_PAYMENTS_BY_ORDER,
        "fact_pos_payment",
        POS_PAYMENT_COLUMNS,
        transform_pos_payment,
    ),
    Job("stock_quants", SQL_STOCK_QUANTS, "fact_stock_quant", STOCK_QUANT_COLUMNS, transform_stock_quant),
    Job("stock_moves", SQL_STOCK_MOVES, "fact_stock_move", STOCK_MOVE_COLUMNS, transform_stock_move),
)


# --- delete reconcile -----------------------------------------------------------------------------------------


@dataclass(frozen=True)
class Reconcile:
    """Ids still in the source (`sql` returns one `id` column, same filter as the load job); mart rows whose `key`
    is not among them get a tombstone (is_deleted = 1)."""

    name: str
    sql: str
    table: str
    key: str


ODOO_RECONCILES = (
    Reconcile("companies_deletes", "SELECT id FROM res_company", "dim_company", "company_id"),
    Reconcile("partners_deletes", "SELECT id FROM res_partner", "dim_partner", "partner_id"),
    Reconcile(
        "products_deletes",
        "SELECT p.id FROM product_product p JOIN product_template t ON t.id = p.product_tmpl_id",
        "dim_product",
        "product_id",
    ),
    Reconcile("taxes_deletes", "SELECT id FROM account_tax", "dim_tax", "tax_id"),
    Reconcile("gl_accounts_deletes", "SELECT id FROM account_account", "dim_gl_account", "account_id"),
    Reconcile("sales_lines_deletes", "SELECT id FROM sale_order_line", "fact_sales_line", "line_id"),
    Reconcile(
        "invoices_deletes",
        "SELECT id FROM account_move WHERE move_type IN ('out_invoice', 'out_refund', 'in_invoice', 'in_refund')",
        "fact_invoice",
        "move_id",
    ),
    Reconcile(
        "gl_lines_deletes", "SELECT id FROM account_move_line WHERE account_id IS NOT NULL", "fact_gl_line", "line_id"
    ),
    Reconcile("pos_lines_deletes", "SELECT id FROM pos_order_line", "fact_pos_line", "line_id"),
    Reconcile("pos_payments_deletes", "SELECT id FROM pos_payment", "fact_pos_payment", "payment_id"),
    Reconcile(
        "stock_quants_deletes",
        "SELECT q.id" + _QUANT_FROM,
        "fact_stock_quant",
        "quant_id",
    ),
    Reconcile("stock_moves_deletes", "SELECT id FROM stock_move WHERE state = 'done'", "fact_stock_move", "move_id"),
)
