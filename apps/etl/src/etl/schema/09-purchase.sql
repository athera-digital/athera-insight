-- Phase 4.5 procurement: purchase order lines with their order header (Odoo purchase + purchase_stock).
-- Tenants without the Odoo app keep this table empty (the ETL job is skipped).

-- PO lines (purchase.order.line, section/note lines left out). state = the order's: draft | sent | to approve |
-- purchase | cancel. open_receipt = the order has no receipt or one not done/cancelled (Odoo's late-receipt rule).
CREATE TABLE IF NOT EXISTS insight.fact_purchase_line
(
    tenant              LowCardinality(String),
    company_id          UInt32,
    line_id             UInt64,
    order_id            UInt64,
    order_ref           String,
    partner_id          UInt32,
    state               LowCardinality(String),
    date_order          DateTime('Asia/Jakarta'),
    date_approve        Nullable(DateTime('Asia/Jakarta')),
    order_date_planned  Nullable(DateTime('Asia/Jakarta')),
    product_id          UInt32,
    qty                 Decimal(18, 3),
    qty_received        Decimal(18, 3),
    qty_invoiced        Decimal(18, 3),
    subtotal            Decimal(18, 2),          -- tax excluded, order currency
    subtotal_company    Decimal(18, 2),          -- tax excluded, company currency (subtotal / order currency_rate)
    currency            LowCardinality(String),
    open_receipt        UInt8,
    write_date          DateTime64(6, 'UTC'),
    is_deleted          UInt8 DEFAULT 0,
    _loaded_at          DateTime DEFAULT now()
)
ENGINE = ReplacingMergeTree(write_date, is_deleted)
PARTITION BY tenant
ORDER BY (tenant, company_id, line_id);

-- Confirmed purchase orders with what is still to receive. is_late = Odoo's "Late Receipts" filter: confirmed,
-- planned date passed, a receipt still open (or none) and a line not fully received. Vendor name from dim_partner.
CREATE OR REPLACE VIEW insight.v_purchase_order AS
SELECT
    l.tenant AS tenant, l.company_id AS company_id, l.order_id AS order_id, any(l.order_ref) AS order_ref,
    any(l.partner_id) AS partner_id, ifNull(any(pt.name), '') AS vendor,
    ifNull(any(l.date_approve), any(l.date_order)) AS date_approve, any(l.order_date_planned) AS date_planned,
    sum(l.subtotal_company) AS amount,
    toDecimal128(round(sumIf(
        toDecimal128(l.subtotal_company, 6) * (l.qty - l.qty_received) / if(l.qty = 0, toDecimal64(1, 3), l.qty),
        l.qty > 0 AND l.qty_received < l.qty), 2), 2)
        AS amount_open,  -- value not received yet, pro rata per line
    countIf(l.qty_received < l.qty) > 0 AS to_receive,
    countIf(l.qty_received < l.qty) > 0 AND any(l.open_receipt) = 1
        AND ifNull(any(l.order_date_planned) <= now(), 0) AS is_late
FROM (SELECT * FROM insight.fact_purchase_line FINAL WHERE is_deleted = 0 AND state = 'purchase') AS l
LEFT JOIN (SELECT tenant, partner_id, name FROM insight.dim_partner FINAL) AS pt
    ON pt.tenant = l.tenant AND pt.partner_id = l.partner_id
GROUP BY l.tenant, l.company_id, l.order_id;
