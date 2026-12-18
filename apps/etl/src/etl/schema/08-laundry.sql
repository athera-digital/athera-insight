-- Phase 4.4b laundry vertical (athera_laundry): tickets per stage, late and unclaimed, as the module's list filters
-- (Sedang diproses, Terlambat, Siap diambil) and its Belum diambil list. Tenants without the module keep these empty.

-- Laundry tickets (athera.laundry.order). state: received | washing | ironing | ready | done | cancel.
-- No balance due: sale.order.amount_unpaid is computed on read in Odoo, not stored.
CREATE TABLE IF NOT EXISTS insight.fact_laundry_order
(
    tenant          LowCardinality(String),
    company_id      UInt32,
    order_id        UInt64,
    ticket          String,
    partner_id      UInt32,
    service_level   String,
    state           LowCardinality(String),
    date_received   DateTime('Asia/Jakarta'),
    date_promised   Nullable(DateTime('Asia/Jakarta')),
    date_ready      Nullable(DateTime('Asia/Jakarta')),
    date_done       Nullable(DateTime('Asia/Jakarta')),
    weight_kg       Decimal(18, 2),
    item_count      UInt32,
    write_date      DateTime64(6, 'UTC'),
    is_deleted      UInt8 DEFAULT 0,
    _loaded_at      DateTime DEFAULT now()
)
ENGINE = ReplacingMergeTree(write_date, is_deleted)
PARTITION BY tenant
ORDER BY (tenant, company_id, order_id);

-- The company's "Belum diambil setelah (hari)" setting (res.company.athera_laundry_unclaimed_days).
CREATE TABLE IF NOT EXISTS insight.dim_laundry_company
(
    tenant          LowCardinality(String),
    company_id      UInt32,
    unclaimed_days  UInt16,
    write_date      DateTime64(6, 'UTC'),
    is_deleted      UInt8 DEFAULT 0,
    _loaded_at      DateTime DEFAULT now()
)
ENGINE = ReplacingMergeTree(write_date, is_deleted)
PARTITION BY tenant
ORDER BY (tenant, company_id);

-- Open tickets now: late = in process and past the promised time; unclaimed = ready for longer than the company's
-- limit (as athera.laundry.order.unclaimed(); no company row = the module default 14; LEFT JOIN gives 0, not
-- NULL); days_waiting = whole 24 h periods like Python timedelta.days; owner name from dim_partner.
CREATE OR REPLACE VIEW insight.v_laundry_open AS
SELECT
    o.tenant AS tenant, o.company_id AS company_id, o.order_id AS order_id, o.ticket AS ticket,
    ifNull(pt.name, '') AS partner_name, o.service_level AS service_level, o.state AS state,
    o.date_received AS date_received, o.date_promised AS date_promised, o.date_ready AS date_ready,
    o.weight_kg AS weight_kg, o.item_count AS item_count,
    o.state IN ('received', 'washing', 'ironing') AND ifNull(o.date_promised < now(), 0)     AS is_late,
    o.state = 'ready' AND o.date_ready < now() - toIntervalDay(if(c.unclaimed_days = 0, 14, c.unclaimed_days)) AS is_unclaimed,
    if(o.state = 'ready', intDiv(dateDiff('second', o.date_ready, now()), 86400), 0)           AS days_waiting
FROM (SELECT * FROM insight.fact_laundry_order FINAL
      WHERE is_deleted = 0 AND state IN ('received', 'washing', 'ironing', 'ready')) AS o
LEFT JOIN (SELECT tenant, company_id, unclaimed_days FROM insight.dim_laundry_company FINAL WHERE is_deleted = 0) AS c
    ON c.tenant = o.tenant AND c.company_id = o.company_id
LEFT JOIN (SELECT tenant, partner_id, name FROM insight.dim_partner FINAL) AS pt
    ON pt.tenant = o.tenant AND pt.partner_id = o.partner_id;
