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
       ARRAY(SELECT r.account_tax_id FROM account_move_line_account_tax_rel r
             WHERE r.account_move_line_id = l.id ORDER BY 1) AS tax_ids,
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
        [int(t) for t in r["tax_ids"] or ()],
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


# --- FnB vertical (Phase 4.4b, athera_fnb) --------------------------------------------------------------------
# account_tax.athera_is_pbjt exists only where athera_fnb is installed; elsewhere the job is skipped.

SQL_FNB_TAXES = f"""
SELECT t.id, t.company_id, t.athera_is_pbjt, t.write_date, t.write_date AS _cursor_ts, t.id AS _cursor_id
FROM account_tax t
WHERE {_keyset("t.write_date", "t.id")}
"""


def transform_fnb_tax(r: Row) -> list[Any]:
    return [int(r["id"]), int(r["company_id"]), 1 if r["athera_is_pbjt"] else 0, to_utc(r["write_date"])]


# Menu cost = athera.fnb.report.food_cost(): active kit BoMs (type phantom) of saleable products, per company (a BoM
# without company applies to every company); cost = Σ component qty in its product unit × component cost for the
# company, per one unit of the menu item. Unit conversion as Odoo 20 uom: qty × from.factor / to.factor.
# One row per (BoM, company): row_id = bom_id × 100000 + company_id. The cursor follows the BoM, its lines, the
# menu template and the components (a cost change writes the component's product_product row).
_MENU_COST = """
SELECT b.id * 100000 + c.id AS row_id, b.id AS bom_id, c.id AS company_id, t.id AS product_tmpl_id,
       {name} AS product_name, t.list_price AS price,
       COALESCE(SUM(bl.product_qty * lu.factor / cu.factor
                     * COALESCE((cp.standard_price ->> c.id::text)::numeric, 0)), 0)
         / NULLIF(b.product_qty * bu.factor / tu.factor, 0) AS cost,
       GREATEST(b.write_date, t.write_date, MAX(bl.write_date), MAX(cp.write_date)) AS write_date
FROM mrp_bom b
JOIN product_template t ON t.id = b.product_tmpl_id
JOIN uom_uom bu ON bu.id = b.uom_id
JOIN uom_uom tu ON tu.id = t.uom_id
JOIN res_company c ON b.company_id IS NULL OR b.company_id = c.id
LEFT JOIN mrp_bom_line bl ON bl.bom_id = b.id
LEFT JOIN uom_uom lu ON lu.id = bl.uom_id
LEFT JOIN product_product cp ON cp.id = bl.product_id
LEFT JOIN product_template ct ON ct.id = cp.product_tmpl_id
LEFT JOIN uom_uom cu ON cu.id = ct.uom_id
WHERE b.type = 'phantom' AND b.active AND t.sale_ok
GROUP BY b.id, c.id, t.id, bu.factor, tu.factor
"""
SQL_FNB_MENU_COSTS = f"""
SELECT m.*, m.write_date AS _cursor_ts, m.row_id AS _cursor_id
FROM ({_MENU_COST.format(name=_tr("t.name"))}) m
WHERE {_keyset("m.write_date", "m.row_id")}
"""


def transform_fnb_menu_cost(r: Row) -> list[Any]:
    return [
        int(r["company_id"]),
        int(r["row_id"]),
        int(r["bom_id"]),
        int(r["product_tmpl_id"]),
        r["product_name"],
        _dec(r["price"], 2),
        _dec(r["cost"], 2),
        to_utc(r["write_date"]),
    ]


# --- installed Athera modules (vertical pages in the web app) ---------------------------------------------------

SQL_MODULES = f"""
SELECT m.id, m.name, m.state, m.write_date, m.write_date AS _cursor_ts, m.id AS _cursor_id
FROM ir_module_module m
WHERE m.name LIKE 'athera%%'
  AND {_keyset("m.write_date", "m.id")}
"""


def transform_module(r: Row) -> list[Any]:
    return [int(r["id"]), r["name"], str(r["state"] or ""), to_utc(r["write_date"])]


# --- retail vertical (Phase 4.4b, athera_retail): PPN digunggung of POS receipts --------------------------------
# Mirrors athera.retail.report.ppn_digunggung(): paid/posted POS orders not singly invoiced (account_move set and not
# one of its session's moves); per line the tax groups of its taxes (l10n_id chart xml ids "<company>_<xmlid>") give
# the transaction code (retail_classify); discount lines (price_unit < 0) count as goods when an ordinary goods line
# of the same order has the same taxes. Taxes as stored on the line (tax_ids): fiscal positions are not mapped.
_RETAIL_SELECT = """
SELECT l.id, o.company_id, l.order_id, COALESCE(o.name, '') AS order_ref, o.date_order, o.state, o.config_id,
       COALESCE(cfg.name ->> 'id_ID', cfg.name ->> 'en_US', '') AS shop,
       (o.account_move IS NOT NULL AND COALESCE(am.pos_session_sales_id, 0) <> o.session_id
        AND COALESCE(am.pos_session_refunds_id, 0) <> o.session_id) AS invoiced,
       ARRAY(SELECT DISTINCT substr(d.name, length(o.company_id::text) + 2)
             FROM account_tax_pos_order_line_rel r
             JOIN account_tax t ON t.id = r.account_tax_id
             JOIN ir_model_data d ON d.model = 'account.tax.group' AND d.res_id = t.tax_group_id
                                 AND d.name LIKE o.company_id::text || '\\_%%'
             WHERE r.pos_order_line_id = l.id) AS tax_groups,
       COALESCE((SELECT SUM(t.amount) FROM account_tax_pos_order_line_rel r
                 JOIN account_tax t ON t.id = r.account_tax_id
                 JOIN ir_model_data d ON d.model = 'account.tax.group' AND d.res_id = t.tax_group_id
                 WHERE r.pos_order_line_id = l.id AND d.name = o.company_id::text || '_l10n_id_tax_group_stlg'), 0)
         AS stlg_rate,
       pt.type = 'service' AS is_service, l.price_unit < 0 AS is_discount,
       EXISTS (
         SELECT 1 FROM pos_order_line g
         JOIN product_product gp ON gp.id = g.product_id
         JOIN product_template gt ON gt.id = gp.product_tmpl_id
         WHERE g.order_id = l.order_id AND gt.type <> 'service' AND g.price_unit >= 0
           AND ARRAY(SELECT gr.account_tax_id FROM account_tax_pos_order_line_rel gr
                     WHERE gr.pos_order_line_id = g.id ORDER BY 1)
             = ARRAY(SELECT lr.account_tax_id FROM account_tax_pos_order_line_rel lr
                     WHERE lr.pos_order_line_id = l.id ORDER BY 1)
       ) AS goods_taxes,
       l.price_subtotal, l.price_subtotal_incl,
       GREATEST(l.write_date, o.write_date) AS write_date,
       {ts} AS _cursor_ts, l.id AS _cursor_id
FROM pos_order_line l
JOIN pos_order o ON o.id = l.order_id
JOIN pos_config cfg ON cfg.id = o.config_id
JOIN product_product pp ON pp.id = l.product_id
JOIN product_template pt ON pt.id = pp.product_tmpl_id
LEFT JOIN account_move am ON am.id = o.account_move
WHERE {where}
"""
SQL_RETAIL_LINES = _RETAIL_SELECT.format(ts="l.write_date", where=_keyset("l.write_date", "l.id"))
SQL_RETAIL_LINES_BY_ORDER = _RETAIL_SELECT.format(ts="o.write_date", where=_keyset("o.write_date", "l.id"))

_GROUP_XMLIDS = {
    "default_tax_group": "default",
    "l10n_id_tax_group_non_luxury_goods": "non_luxury",
    "l10n_id_tax_group_luxury_goods": "luxury",
    "l10n_id_tax_group_stlg": "stlg",
    "l10n_id_tax_group_0": "zero",
    "l10n_id_tax_group_exempt": "exempt",
    "l10n_id_tax_group_vat_collector": "collector",
}


def retail_classify(tax_groups: Sequence[str]) -> tuple[str, bool]:
    """(trx_code, non_luxury) as athera_retail `_classify`; trx_code "" = VAT-collector line (left out)."""
    keys = {_GROUP_XMLIDS[g] for g in tax_groups if g in _GROUP_XMLIDS}
    if "collector" in keys:
        return "", False
    if "zero" in keys:
        return "07", False
    if "exempt" in keys:
        return "08", False
    if keys & {"non_luxury", "luxury", "default", "stlg"}:
        return "Normal", "non_luxury" in keys
    return "NoVAT", False


def transform_retail_line(r: Row) -> list[Any]:
    trx_code, non_luxury = retail_classify(r["tax_groups"] or ())
    if r["is_discount"]:
        good_service = "A" if r["goods_taxes"] else "B"
    else:
        good_service = "B" if r["is_service"] else "A"
    return [
        int(r["company_id"]),
        int(r["id"]),
        int(r["order_id"]),
        r["order_ref"],
        to_utc(r["date_order"]),
        str(r["state"] or ""),
        int(r["config_id"]),
        str(r["shop"] or ""),
        1 if r["invoiced"] else 0,
        trx_code,
        good_service,
        1 if non_luxury else 0,
        _dec(r["stlg_rate"], 4),
        _dec(r["price_subtotal"], 2),
        _dec(Decimal(str(r["price_subtotal_incl"] or 0)) - Decimal(str(r["price_subtotal"] or 0)), 2),
        to_utc(r["write_date"]),
    ]


# --- 3PL vertical (Phase 4.4b, athera_3pl): monthly billing per owner and daily stock snapshots ------------------
# A billing's amount and status are its invoice's (posting writes the invoice, not the billing): second job by the
# invoice's write_date.
_3PL_BILLING_SELECT = """
SELECT b.id, c.company_id, b.contract_id, c.name AS contract_name, c.partner_id, b.date_from, b.date_to,
       COALESCE(m.name, '') AS invoice_name, COALESCE(m.state, '') AS invoice_state,
       COALESCE(m.amount_untaxed, 0) AS amount_untaxed,
       GREATEST(b.write_date, m.write_date) AS write_date, {ts} AS _cursor_ts, b.id AS _cursor_id
FROM athera_3pl_billing b
JOIN athera_3pl_contract c ON c.id = b.contract_id
{join} account_move m ON m.id = b.move_id
WHERE {where}
"""
SQL_3PL_BILLINGS = _3PL_BILLING_SELECT.format(
    ts="b.write_date", join="LEFT JOIN", where=_keyset("b.write_date", "b.id")
)
SQL_3PL_BILLINGS_BY_MOVE = _3PL_BILLING_SELECT.format(
    ts="m.write_date", join="JOIN", where=_keyset("m.write_date", "b.id")
)


def transform_3pl_billing(r: Row) -> list[Any]:
    return [
        int(r["company_id"]),
        int(r["id"]),
        int(r["contract_id"]),
        r["contract_name"] or "",
        int(r["partner_id"]),
        r["date_from"],
        r["date_to"],
        str(r["invoice_name"] or ""),
        str(r["invoice_state"] or ""),
        _dec(r["amount_untaxed"], 2),
        to_utc(r["write_date"]),
    ]


SQL_3PL_SNAPSHOTS = f"""
SELECT s.id, c.company_id, s.contract_id, c.partner_id, s.date, s.pallets, s.volume, s.locations, s.write_date,
       s.write_date AS _cursor_ts, s.id AS _cursor_id
FROM athera_3pl_snapshot s
JOIN athera_3pl_contract c ON c.id = s.contract_id
WHERE {_keyset("s.write_date", "s.id")}
"""


def transform_3pl_snapshot(r: Row) -> list[Any]:
    return [
        int(r["company_id"]),
        int(r["id"]),
        int(r["contract_id"]),
        int(r["partner_id"]),
        r["date"],
        int(r["pallets"] or 0),
        _dec(r["volume"], 3),
        int(r["locations"] or 0),
        to_utc(r["write_date"]),
    ]


# --- laundry vertical (Phase 4.4b, athera_laundry): tickets per stage, late, unclaimed ---------------------------
SQL_LAUNDRY_ORDERS = f"""
SELECT o.id, o.company_id, o.name, o.partner_id, COALESCE(sl.name, '') AS service_level, o.state, o.date_received,
       o.date_promised, o.date_ready, o.date_done, o.weight_kg, o.item_count, o.write_date,
       o.write_date AS _cursor_ts, o.id AS _cursor_id
FROM athera_laundry_order o
LEFT JOIN athera_laundry_service_level sl ON sl.id = o.service_level_id
WHERE {_keyset("o.write_date", "o.id")}
"""


def _opt_utc(value: Any) -> Any:
    return to_utc(value) if value is not None else None


def transform_laundry_order(r: Row) -> list[Any]:
    return [
        int(r["company_id"]),
        int(r["id"]),
        r["name"] or "",
        int(r["partner_id"] or 0),
        r["service_level"] or "",
        str(r["state"] or ""),
        to_utc(r["date_received"]),
        _opt_utc(r["date_promised"]),
        _opt_utc(r["date_ready"]),
        _opt_utc(r["date_done"]),
        _dec(r["weight_kg"], 2),
        int(r["item_count"] or 0),
        to_utc(r["write_date"]),
    ]


SQL_LAUNDRY_COMPANIES = f"""
SELECT c.id, c.athera_laundry_unclaimed_days, c.write_date, c.write_date AS _cursor_ts, c.id AS _cursor_id
FROM res_company c
WHERE {_keyset("c.write_date", "c.id")}
"""


def transform_laundry_company(r: Row) -> list[Any]:
    return [int(r["id"]), int(r["athera_laundry_unclaimed_days"] or 14), to_utc(r["write_date"])]


# --- procurement (Phase 4.5): purchase order lines (purchase + purchase_stock) -----------------------------------
# State, dates and receipts live on the order: second job by the order's write_date. open_receipt follows Odoo's
# late-receipt rule (purchase_stock _get_domain_is_late): no receipt, or one not done/cancelled.
_PURCHASE_SELECT = """
SELECT l.id, o.company_id, l.order_id, o.name AS order_ref, o.partner_id, o.state, o.date_order, o.date_approve,
       o.date_planned AS order_date_planned, l.product_id, l.product_qty, l.qty_received, l.qty_invoiced,
       l.price_subtotal, o.currency_rate, COALESCE(cur.name, '') AS currency,
       (NOT EXISTS (SELECT 1 FROM purchase_order_stock_picking_rel r WHERE r.purchase_order_id = o.id)
        OR EXISTS (SELECT 1 FROM purchase_order_stock_picking_rel r
                   JOIN stock_picking p ON p.id = r.stock_picking_id
                   WHERE r.purchase_order_id = o.id AND p.state NOT IN ('done', 'cancel'))) AS open_receipt,
       GREATEST(l.write_date, o.write_date) AS write_date, {ts} AS _cursor_ts, l.id AS _cursor_id
FROM purchase_order_line l
JOIN purchase_order o ON o.id = l.order_id
LEFT JOIN res_currency cur ON cur.id = o.currency_id
WHERE l.display_type IS NULL AND {where}
"""
SQL_PURCHASE_LINES = _PURCHASE_SELECT.format(ts="l.write_date", where=_keyset("l.write_date", "l.id"))
SQL_PURCHASE_LINES_BY_ORDER = _PURCHASE_SELECT.format(ts="o.write_date", where=_keyset("o.write_date", "l.id"))


def transform_purchase_line(r: Row) -> list[Any]:
    subtotal = Decimal(str(r["price_subtotal"] or 0))
    rate = Decimal(str(r["currency_rate"] or 0))
    return [
        int(r["company_id"]),
        int(r["id"]),
        int(r["order_id"]),
        r["order_ref"] or "",
        int(r["partner_id"]),
        str(r["state"] or ""),
        to_utc(r["date_order"]),
        _opt_utc(r["date_approve"]),
        _opt_utc(r["order_date_planned"]),
        int(r["product_id"] or 0),
        _dec(r["product_qty"], 3),
        _dec(r["qty_received"], 3),
        _dec(r["qty_invoiced"], 3),
        _dec(subtotal, 2),
        _dec(subtotal / rate if rate else subtotal, 2),
        str(r["currency"] or ""),
        1 if r["open_receipt"] else 0,
        to_utc(r["write_date"]),
    ]


# --- HR (Phase 4.6): employees without personal data (hr + hr.version of Odoo 20) ---------------------------------
# Only ids, company, department, job, active and the join/leave dates: no names or other personal fields. Department
# and job live on the employee's current version (`current_version_id`, refreshed daily by Odoo): second job by the
# version's write_date. Joined = Odoo's seniority date (`first_contract_date`), else the record's creation day;
# left = the latest departure on or after that date (an older one belongs to a block before a re-hire).
_HR_EMPLOYEE_SELECT = """
SELECT e.id, e.company_id, v.department_id, v.job_id, e.active,
       COALESCE(e.first_contract_date, (e.create_date AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Jakarta')::date)
           AS date_joined,
       (SELECT max(d.departure_date) FROM hr_employee_departure d WHERE d.employee_id = e.id) AS date_left,
       GREATEST(e.write_date, v.write_date) AS write_date, {ts} AS _cursor_ts, e.id AS _cursor_id
FROM hr_employee e
JOIN hr_version v ON v.id = e.current_version_id
WHERE {where}
"""
SQL_HR_EMPLOYEES = _HR_EMPLOYEE_SELECT.format(ts="e.write_date", where=_keyset("e.write_date", "e.id"))
SQL_HR_EMPLOYEES_BY_VERSION = _HR_EMPLOYEE_SELECT.format(ts="v.write_date", where=_keyset("v.write_date", "e.id"))
SQL_HR_DEPARTMENTS = f"""
SELECT d.id, d.company_id, {_tr("d.name")} AS name, d.write_date, d.write_date AS _cursor_ts, d.id AS _cursor_id
FROM hr_department d
WHERE {_keyset("d.write_date", "d.id")}
"""
SQL_HR_JOBS = f"""
SELECT j.id, j.company_id, {_tr("j.name")} AS name, j.write_date, j.write_date AS _cursor_ts, j.id AS _cursor_id
FROM hr_job j
WHERE {_keyset("j.write_date", "j.id")}
"""


def transform_hr_employee(r: Row) -> list[Any]:
    joined, left = r["date_joined"], r["date_left"]
    return [
        int(r["company_id"]),
        int(r["id"]),
        int(r["department_id"] or 0),
        int(r["job_id"] or 0),
        1 if r["active"] else 0,
        joined,
        left if left is not None and joined is not None and left >= joined else None,
        to_utc(r["write_date"]),
    ]


def transform_hr_name(r: Row) -> list[Any]:
    return [int(r["id"]), int(r["company_id"] or 0), r["name"] or "", to_utc(r["write_date"])]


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
    "tax_ids",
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
MODULE_COLUMNS = ("module_id", "name", "state", "write_date")
RETAIL_LINE_COLUMNS = (
    "company_id",
    "line_id",
    "order_id",
    "order_ref",
    "order_date",
    "state",
    "config_id",
    "shop",
    "invoiced",
    "trx_code",
    "good_service",
    "non_luxury",
    "stlg_rate",
    "base",
    "booked_tax",
    "write_date",
)
TPL_BILLING_COLUMNS = (
    "company_id",
    "billing_id",
    "contract_id",
    "contract_name",
    "partner_id",
    "date_from",
    "date_to",
    "invoice_name",
    "invoice_state",
    "amount_untaxed",
    "write_date",
)
TPL_SNAPSHOT_COLUMNS = (
    "company_id",
    "snapshot_id",
    "contract_id",
    "partner_id",
    "date",
    "pallets",
    "volume",
    "locations",
    "write_date",
)
LAUNDRY_ORDER_COLUMNS = (
    "company_id",
    "order_id",
    "ticket",
    "partner_id",
    "service_level",
    "state",
    "date_received",
    "date_promised",
    "date_ready",
    "date_done",
    "weight_kg",
    "item_count",
    "write_date",
)
LAUNDRY_COMPANY_COLUMNS = ("company_id", "unclaimed_days", "write_date")
PURCHASE_LINE_COLUMNS = (
    "company_id",
    "line_id",
    "order_id",
    "order_ref",
    "partner_id",
    "state",
    "date_order",
    "date_approve",
    "order_date_planned",
    "product_id",
    "qty",
    "qty_received",
    "qty_invoiced",
    "subtotal",
    "subtotal_company",
    "currency",
    "open_receipt",
    "write_date",
)
HR_EMPLOYEE_COLUMNS = (
    "company_id",
    "employee_id",
    "department_id",
    "job_id",
    "active",
    "date_joined",
    "date_left",
    "write_date",
)
HR_DEPARTMENT_COLUMNS = ("department_id", "company_id", "name", "write_date")
HR_JOB_COLUMNS = ("job_id", "company_id", "name", "write_date")
FNB_TAX_COLUMNS = ("tax_id", "company_id", "is_pbjt", "write_date")
FNB_MENU_COST_COLUMNS = (
    "company_id",
    "row_id",
    "bom_id",
    "product_tmpl_id",
    "product_name",
    "price",
    "cost",
    "write_date",
)

ODOO_JOBS = (
    Job("companies", SQL_COMPANIES, "dim_company", COMPANY_COLUMNS, transform_company),
    Job("partners", SQL_PARTNERS, "dim_partner", PARTNER_COLUMNS, transform_partner),
    Job("products", SQL_PRODUCTS, "dim_product", PRODUCT_COLUMNS, transform_product),
    Job("gl_accounts", SQL_GL_ACCOUNTS, "dim_gl_account", GL_ACCOUNT_COLUMNS, transform_gl_account),
    Job("sales_lines", SQL_SALES_LINES, "fact_sales_line", SALES_COLUMNS, transform_sales_line),
    Job("sales_lines_by_order", SQL_SALES_LINES_BY_ORDER, "fact_sales_line", SALES_COLUMNS, transform_sales_line),
    Job("invoices", SQL_INVOICES, "fact_invoice", INVOICE_COLUMNS, transform_invoice),
    Job("taxes", SQL_TAXES, "dim_tax", TAX_COLUMNS, transform_tax),
    # "_v3": new names start without a watermark, so the first pass reloads every journal item with the columns
    # added since (move_ref, tax_line_id: 03-finance.sql; tax_ids: 05-fnb.sql); same write_date, so the reloaded row
    # replaces the old one under FINAL.
    Job("gl_lines_v3", SQL_GL_LINES, "fact_gl_line", GL_LINE_COLUMNS, transform_gl_line),
    Job("gl_lines_by_move_v3", SQL_GL_LINES_BY_MOVE, "fact_gl_line", GL_LINE_COLUMNS, transform_gl_line),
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
    Job("modules", SQL_MODULES, "dim_module", MODULE_COLUMNS, transform_module),
    # Skipped where point_of_sale is not installed; loaded for every POS tenant (cheap), shown where athera_retail is.
    Job("retail_lines", SQL_RETAIL_LINES, "fact_retail_pos_line", RETAIL_LINE_COLUMNS, transform_retail_line),
    Job(
        "retail_lines_by_order",
        SQL_RETAIL_LINES_BY_ORDER,
        "fact_retail_pos_line",
        RETAIL_LINE_COLUMNS,
        transform_retail_line,
    ),
    # Skipped where athera_fnb / mrp is not installed.
    Job("fnb_taxes", SQL_FNB_TAXES, "dim_fnb_tax", FNB_TAX_COLUMNS, transform_fnb_tax),
    Job("fnb_menu_costs", SQL_FNB_MENU_COSTS, "fact_fnb_menu_cost", FNB_MENU_COST_COLUMNS, transform_fnb_menu_cost),
    # Skipped where athera_3pl is not installed.
    Job("3pl_billings", SQL_3PL_BILLINGS, "fact_3pl_billing", TPL_BILLING_COLUMNS, transform_3pl_billing),
    Job(
        "3pl_billings_by_move",
        SQL_3PL_BILLINGS_BY_MOVE,
        "fact_3pl_billing",
        TPL_BILLING_COLUMNS,
        transform_3pl_billing,
    ),
    Job("3pl_snapshots", SQL_3PL_SNAPSHOTS, "fact_3pl_snapshot", TPL_SNAPSHOT_COLUMNS, transform_3pl_snapshot),
    # Skipped where purchase_stock is not installed.
    Job("purchase_lines", SQL_PURCHASE_LINES, "fact_purchase_line", PURCHASE_LINE_COLUMNS, transform_purchase_line),
    Job(
        "purchase_lines_by_order",
        SQL_PURCHASE_LINES_BY_ORDER,
        "fact_purchase_line",
        PURCHASE_LINE_COLUMNS,
        transform_purchase_line,
    ),
    # Skipped where hr is not installed.
    Job("hr_employees", SQL_HR_EMPLOYEES, "fact_hr_employee", HR_EMPLOYEE_COLUMNS, transform_hr_employee),
    Job(
        "hr_employees_by_version",
        SQL_HR_EMPLOYEES_BY_VERSION,
        "fact_hr_employee",
        HR_EMPLOYEE_COLUMNS,
        transform_hr_employee,
    ),
    Job("hr_departments", SQL_HR_DEPARTMENTS, "dim_hr_department", HR_DEPARTMENT_COLUMNS, transform_hr_name),
    Job("hr_jobs", SQL_HR_JOBS, "dim_hr_job", HR_JOB_COLUMNS, transform_hr_name),
    # Skipped where athera_laundry is not installed (missing table / column).
    Job("laundry_orders", SQL_LAUNDRY_ORDERS, "fact_laundry_order", LAUNDRY_ORDER_COLUMNS, transform_laundry_order),
    Job(
        "laundry_companies",
        SQL_LAUNDRY_COMPANIES,
        "dim_laundry_company",
        LAUNDRY_COMPANY_COLUMNS,
        transform_laundry_company,
    ),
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
    Reconcile(
        "modules_deletes", "SELECT id FROM ir_module_module WHERE name LIKE 'athera%'", "dim_module", "module_id"
    ),
    Reconcile("retail_lines_deletes", "SELECT id FROM pos_order_line", "fact_retail_pos_line", "line_id"),
    # Reads athera_is_pbjt only so that the reconcile is skipped, like the load, where athera_fnb is not installed.
    Reconcile("fnb_taxes_deletes", "SELECT id, athera_is_pbjt FROM account_tax", "dim_fnb_tax", "tax_id"),
    Reconcile(
        "fnb_menu_costs_deletes",
        "SELECT row_id AS id FROM (" + _MENU_COST.format(name="''") + ") m",
        "fact_fnb_menu_cost",
        "row_id",
    ),
    Reconcile("3pl_billings_deletes", "SELECT id FROM athera_3pl_billing", "fact_3pl_billing", "billing_id"),
    Reconcile("3pl_snapshots_deletes", "SELECT id FROM athera_3pl_snapshot", "fact_3pl_snapshot", "snapshot_id"),
    Reconcile(
        "purchase_lines_deletes",
        "SELECT id FROM purchase_order_line WHERE display_type IS NULL",
        "fact_purchase_line",
        "line_id",
    ),
    Reconcile("hr_employees_deletes", "SELECT id FROM hr_employee", "fact_hr_employee", "employee_id"),
    Reconcile("hr_departments_deletes", "SELECT id FROM hr_department", "dim_hr_department", "department_id"),
    Reconcile("hr_jobs_deletes", "SELECT id FROM hr_job", "dim_hr_job", "job_id"),
    Reconcile("laundry_orders_deletes", "SELECT id FROM athera_laundry_order", "fact_laundry_order", "order_id"),
    # Reads the module column only so that the reconcile is skipped, like the load, where the module is missing.
    Reconcile(
        "laundry_companies_deletes",
        "SELECT id, athera_laundry_unclaimed_days FROM res_company",
        "dim_laundry_company",
        "company_id",
    ),
)
