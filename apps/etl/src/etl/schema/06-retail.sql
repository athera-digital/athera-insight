-- Phase 4.4b retail vertical (athera_retail): PPN digunggung of POS receipts, as athera.retail.report.ppn_digunggung.
-- Also the installed Athera modules: the web app shows a vertical page only where its module is installed.

-- Athera modules per tenant (Odoo ir.module.module, names athera*). state: installed | uninstalled | to upgrade | …
CREATE TABLE IF NOT EXISTS insight.dim_module
(
    tenant        LowCardinality(String),
    module_id     UInt32,
    name          String,
    state         LowCardinality(String),
    write_date    DateTime64(6, 'UTC'),
    is_deleted    UInt8 DEFAULT 0,
    _loaded_at    DateTime DEFAULT now()
)
ENGINE = ReplacingMergeTree(write_date, is_deleted)
PARTITION BY tenant
ORDER BY (tenant, module_id);

-- POS lines with their PPN digunggung classification (ETL retail_classify). trx_code: Normal | 07 | 08 | NoVAT, ''
-- = taxed for a VAT collector (left out); good_service: A goods | B services; invoiced = order has its own invoice
-- (left out: reported with a normal tax invoice).
CREATE TABLE IF NOT EXISTS insight.fact_retail_pos_line
(
    tenant        LowCardinality(String),
    company_id    UInt32,
    line_id       UInt64,
    order_id      UInt64,
    order_ref     String,
    order_date    DateTime('Asia/Jakarta'),
    state         LowCardinality(String),
    config_id     UInt32,
    shop          String,
    invoiced      UInt8,
    trx_code      LowCardinality(String),
    good_service  LowCardinality(String),
    non_luxury    UInt8,
    stlg_rate     Decimal(10, 4),
    base          Decimal(18, 2),                -- tax excluded, negative on refunds
    booked_tax    Decimal(18, 2),                -- taxes on the receipt
    write_date    DateTime64(6, 'UTC'),
    is_deleted    UInt8 DEFAULT 0,
    _loaded_at    DateTime DEFAULT now()
)
ENGINE = ReplacingMergeTree(write_date, is_deleted)
PARTITION BY tenant
ORDER BY (tenant, company_id, line_id);

-- Rows of the monthly recap (one per local day, shop, code, goods/services, DPP rule, STLG rate), rounded to rupiah
-- like the module: base; other_base = 11/12 × base for non-luxury goods (DPP nilai lain), else base; vat = 12 % ×
-- other_base (0 for NoVAT); stlg = rate × other_base. ClickHouse rounds Decimal half away from zero (= float_round).
CREATE OR REPLACE VIEW insight.v_ppn_digunggung AS
SELECT
    tenant, company_id, day, config_id, shop, trx_code, good_service, non_luxury, stlg_rate,
    toDecimal128(round(sum_base, 0), 2)                                                        AS base,
    toDecimal128(if(non_luxury = 1, round(toDecimal128(base, 6) * 11 / 12, 0), toDecimal128(base, 6)), 2) AS other_base,
    toDecimal128(if(trx_code = 'NoVAT', toDecimal128(0, 6), round(toDecimal128(other_base, 6) * 12 / 100, 0)), 2) AS vat,
    toDecimal128(round(toDecimal128(other_base, 6) * stlg_rate / 100, 0), 2)                   AS stlg,
    booked_tax
FROM
(
    SELECT
        tenant, company_id, toDate(order_date) AS day, config_id, any(shop) AS shop, trx_code, good_service,
        non_luxury, stlg_rate, sum(base) AS sum_base, sum(booked_tax) AS booked_tax
    FROM insight.fact_retail_pos_line FINAL
    WHERE state IN ('paid', 'done') AND invoiced = 0 AND trx_code != ''
    GROUP BY tenant, company_id, day, config_id, trx_code, good_service, non_luxury, stlg_rate
);
