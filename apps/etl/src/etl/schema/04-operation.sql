-- Phase 4.4a operation dashboards: Point of Sale lines and payments, stock on hand and done stock moves.
-- Tenants without the Odoo app (point_of_sale, stock) keep these tables empty (the ETL job is skipped).

-- POS order lines (Odoo pos.order.line + order header). state: draft | cancel | paid | done (posted).
CREATE TABLE IF NOT EXISTS insight.fact_pos_line
(
    tenant        LowCardinality(String),
    company_id    UInt32,
    line_id       UInt64,
    order_id      UInt64,
    order_ref     String,
    order_date    DateTime('Asia/Jakarta'),
    state         LowCardinality(String),
    product_id    UInt32,
    qty           Decimal(18, 3),                -- negative on refunds
    subtotal      Decimal(18, 2),                -- tax excluded
    total         Decimal(18, 2),                -- tax included
    total_cost    Decimal(18, 2),
    write_date    DateTime64(6, 'UTC'),
    is_deleted    UInt8 DEFAULT 0,
    _loaded_at    DateTime DEFAULT now()
)
ENGINE = ReplacingMergeTree(write_date, is_deleted)
PARTITION BY tenant
ORDER BY (tenant, company_id, line_id);

-- POS payments with their method (Odoo pos.payment). method_type: cash | bank | pay_later. state = the order's.
CREATE TABLE IF NOT EXISTS insight.fact_pos_payment
(
    tenant        LowCardinality(String),
    company_id    UInt32,
    payment_id    UInt64,
    order_id      UInt64,
    payment_date  DateTime('Asia/Jakarta'),
    state         LowCardinality(String),
    method_id     UInt32,
    method_name   String,
    method_type   LowCardinality(String),
    amount        Decimal(18, 2),                -- negative on refunds and change
    write_date    DateTime64(6, 'UTC'),
    is_deleted    UInt8 DEFAULT 0,
    _loaded_at    DateTime DEFAULT now()
)
ENGINE = ReplacingMergeTree(write_date, is_deleted)
PARTITION BY tenant
ORDER BY (tenant, company_id, payment_id);

-- Stock on hand in internal/transit locations (Odoo stock.quant). Odoo 20 computes quant value on read, so the mart
-- keeps the product's cost for the company (standard_price; AVCO keeps it at value / qty) and values = qty × cost.
-- owned = 0 for stock owned by another partner (e.g. 3PL customers' goods): not valued by Odoo either.
CREATE TABLE IF NOT EXISTS insight.fact_stock_quant
(
    tenant        LowCardinality(String),
    company_id    UInt32,
    quant_id      UInt64,
    product_id    UInt32,
    location_id   UInt32,
    owned         UInt8,
    quantity      Decimal(18, 3),
    unit_cost     Decimal(18, 4),
    write_date    DateTime64(6, 'UTC'),
    is_deleted    UInt8 DEFAULT 0,
    _loaded_at    DateTime DEFAULT now()
)
ENGINE = ReplacingMergeTree(write_date, is_deleted)
PARTITION BY tenant
ORDER BY (tenant, company_id, quant_id);

-- Done stock moves (Odoo stock.move, state done). qty in the product's unit. *_usage: internal | transit | supplier |
-- customer | inventory | production | view.
CREATE TABLE IF NOT EXISTS insight.fact_stock_move
(
    tenant        LowCardinality(String),
    company_id    UInt32,
    move_id       UInt64,
    date          DateTime('Asia/Jakarta'),
    product_id    UInt32,
    qty           Decimal(18, 3),
    from_usage    LowCardinality(String),
    to_usage      LowCardinality(String),
    write_date    DateTime64(6, 'UTC'),
    is_deleted    UInt8 DEFAULT 0,
    _loaded_at    DateTime DEFAULT now()
)
ENGINE = ReplacingMergeTree(write_date, is_deleted)
PARTITION BY tenant
ORDER BY (tenant, company_id, move_id);

-- POS sales per local day and hour (paid and posted orders; refunds net out).
CREATE OR REPLACE VIEW insight.v_pos_hourly AS
SELECT
    l.tenant                  AS tenant,
    l.company_id              AS company_id,
    toDate(l.order_date)      AS day,
    toHour(l.order_date)      AS hour,
    sum(l.subtotal)           AS revenue,
    sum(l.total)              AS total,
    uniqExact(l.order_id)     AS orders
FROM insight.fact_pos_line AS l FINAL
WHERE l.state IN ('paid', 'done')
GROUP BY tenant, company_id, day, hour;

-- POS payments per local day and method (paid and posted orders). Cash change is a negative cash payment.
CREATE OR REPLACE VIEW insight.v_pos_payment_daily AS
SELECT
    p.tenant                  AS tenant,
    p.company_id              AS company_id,
    toDate(p.payment_date)    AS day,
    p.method_name             AS method_name,
    p.method_type             AS method_type,
    sum(p.amount)             AS amount,
    countIf(p.amount > 0)     AS payments
FROM insight.fact_pos_payment AS p FINAL
WHERE p.state IN ('paid', 'done')
GROUP BY tenant, company_id, day, method_name, method_type;

-- Owned stock per product and company with its value and last outgoing move (internal/transit → elsewhere).
CREATE OR REPLACE VIEW insight.v_stock_on_hand AS
SELECT
    q.tenant                                   AS tenant,
    q.company_id                               AS company_id,
    q.product_id                               AS product_id,
    ifNull(p.default_code, '')                 AS default_code,
    ifNull(p.name, '')                         AS product_name,
    ifNull(p.category, '')                     AS category,
    sum(q.quantity)                            AS quantity,
    sum(q.quantity * q.unit_cost)              AS value,
    any(o.last_out)                            AS last_out
FROM insight.fact_stock_quant AS q FINAL
LEFT JOIN (SELECT tenant, product_id, default_code, name, category FROM insight.dim_product FINAL) AS p
    ON p.tenant = q.tenant AND p.product_id = q.product_id
LEFT JOIN (
    SELECT tenant, company_id, product_id, toNullable(max(date)) AS last_out
    FROM insight.fact_stock_move FINAL
    WHERE from_usage IN ('internal', 'transit') AND to_usage NOT IN ('internal', 'transit')
    GROUP BY tenant, company_id, product_id
) AS o ON o.tenant = q.tenant AND o.company_id = q.company_id AND o.product_id = q.product_id
WHERE q.owned = 1
GROUP BY tenant, company_id, product_id, default_code, product_name, category;
