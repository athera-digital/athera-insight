-- Phase 4.4b 3PL vertical (athera_3pl): monthly billing per owner (athera.3pl.billing + its invoice) and the daily
-- end-of-day stock snapshots it bills storage from (athera.3pl.snapshot). Tenants without the module keep these empty.

-- One monthly billing of one contract. invoice_state: draft | posted | cancel, '' = invoice deleted (billing kept).
-- amount_untaxed = the invoice's, as the module's Tagihan list shows it.
CREATE TABLE IF NOT EXISTS insight.fact_3pl_billing
(
    tenant          LowCardinality(String),
    company_id      UInt32,
    billing_id      UInt64,
    contract_id     UInt32,
    contract_name   String,
    partner_id      UInt32,
    date_from       Date,
    date_to         Date,
    invoice_name    String,
    invoice_state   LowCardinality(String),
    amount_untaxed  Decimal(18, 2),
    write_date      DateTime64(6, 'UTC'),
    is_deleted      UInt8 DEFAULT 0,
    _loaded_at      DateTime DEFAULT now()
)
ENGINE = ReplacingMergeTree(write_date, is_deleted)
PARTITION BY tenant
ORDER BY (tenant, company_id, billing_id);

-- End-of-day stock of one contract's owner (pallets = outermost packages, volume m³, locations used).
CREATE TABLE IF NOT EXISTS insight.fact_3pl_snapshot
(
    tenant        LowCardinality(String),
    company_id    UInt32,
    snapshot_id   UInt64,
    contract_id   UInt32,
    partner_id    UInt32,
    date          Date,
    pallets       UInt32,
    volume        Decimal(18, 3),
    locations     UInt32,
    write_date    DateTime64(6, 'UTC'),
    is_deleted    UInt8 DEFAULT 0,
    _loaded_at    DateTime DEFAULT now()
)
ENGINE = ReplacingMergeTree(write_date, is_deleted)
PARTITION BY tenant
ORDER BY (tenant, company_id, snapshot_id);

-- Billings with a live invoice (cancelled and deleted invoices left out, as the module re-bills those), owner name.
CREATE OR REPLACE VIEW insight.v_3pl_billing AS
SELECT
    b.tenant, b.company_id, b.billing_id, b.contract_id, b.contract_name, b.partner_id,
    ifNull(pt.name, '') AS partner_name, b.date_from, b.date_to, b.invoice_name, b.invoice_state, b.amount_untaxed
FROM (SELECT * FROM insight.fact_3pl_billing FINAL WHERE is_deleted = 0 AND invoice_state IN ('draft', 'posted')) AS b
LEFT JOIN (SELECT tenant, partner_id, name FROM insight.dim_partner FINAL) AS pt
    ON pt.tenant = b.tenant AND pt.partner_id = b.partner_id;

-- Daily snapshots with the owner name.
CREATE OR REPLACE VIEW insight.v_3pl_snapshot AS
SELECT
    s.tenant, s.company_id, s.contract_id, s.partner_id, ifNull(pt.name, '') AS partner_name, s.date, s.pallets,
    s.volume, s.locations
FROM (SELECT * FROM insight.fact_3pl_snapshot FINAL WHERE is_deleted = 0) AS s
LEFT JOIN (SELECT tenant, partner_id, name FROM insight.dim_partner FINAL) AS pt
    ON pt.tenant = s.tenant AND pt.partner_id = s.partner_id;
