-- Athera Insight mart. Idempotent: every statement can run again on an existing database.
-- Adapted from efn-platform infra/clickhouse/init/01, 03, 04, with `tenant` added as the first key everywhere.
--
-- Loading model (ETL): incremental by source write_date with an overlap window, so rows arrive more than once.
-- ReplacingMergeTree(write_date, is_deleted) keeps the newest version per ORDER BY key; queries read through the
-- v_* views, which use FINAL. ORDER BY holds only immutable ids (tenant, company_id, record id), never dates, so
-- an edited date cannot leave a duplicate behind. Partitions are per tenant: dedup only works inside a partition,
-- and dropping a tenant is one `ALTER TABLE … DROP PARTITION`.
-- Records deleted in the source are written again with is_deleted = 1 by the ETL's reconcile pass.

CREATE DATABASE IF NOT EXISTS insight;

-- Tenants known to the ETL (one row per configured source).
CREATE TABLE IF NOT EXISTS insight.dim_tenant
(
    tenant      LowCardinality(String),
    name        String,
    kind        LowCardinality(String),          -- odoo | external
    updated_at  DateTime64(6, 'UTC'),
    _loaded_at  DateTime DEFAULT now()
)
ENGINE = ReplacingMergeTree(updated_at)
ORDER BY tenant;

CREATE TABLE IF NOT EXISTS insight.dim_company
(
    tenant      LowCardinality(String),
    company_id  UInt32,
    name        String,
    currency    LowCardinality(String),
    write_date  DateTime64(6, 'UTC'),
    is_deleted  UInt8 DEFAULT 0,
    _loaded_at  DateTime DEFAULT now()
)
ENGINE = ReplacingMergeTree(write_date, is_deleted)
PARTITION BY tenant
ORDER BY (tenant, company_id);

CREATE TABLE IF NOT EXISTS insight.dim_partner
(
    tenant      LowCardinality(String),
    partner_id  UInt32,
    name        String,
    is_company  UInt8,
    city        String,
    country     LowCardinality(String),
    write_date  DateTime64(6, 'UTC'),
    is_deleted  UInt8 DEFAULT 0,
    _loaded_at  DateTime DEFAULT now()
)
ENGINE = ReplacingMergeTree(write_date, is_deleted)
PARTITION BY tenant
ORDER BY (tenant, partner_id);

CREATE TABLE IF NOT EXISTS insight.dim_product
(
    tenant        LowCardinality(String),
    product_id    UInt32,
    template_id   UInt32,
    default_code  String,
    name          String,
    category      LowCardinality(String),
    product_type  LowCardinality(String),        -- consu | service | combo
    active        UInt8,
    write_date    DateTime64(6, 'UTC'),
    is_deleted    UInt8 DEFAULT 0,
    _loaded_at    DateTime DEFAULT now()
)
ENGINE = ReplacingMergeTree(write_date, is_deleted)
PARTITION BY tenant
ORDER BY (tenant, product_id);

CREATE TABLE IF NOT EXISTS insight.dim_gl_account
(
    tenant          LowCardinality(String),
    account_id      UInt32,
    code            String,
    name            String,
    account_type    LowCardinality(String),      -- Odoo account_type, e.g. income, expense_direct_cost, asset_receivable
    internal_group  LowCardinality(String),      -- asset | liability | equity | income | expense | off
    active          UInt8,
    write_date      DateTime64(6, 'UTC'),
    is_deleted      UInt8 DEFAULT 0,
    _loaded_at      DateTime DEFAULT now()
)
ENGINE = ReplacingMergeTree(write_date, is_deleted)
PARTITION BY tenant
ORDER BY (tenant, account_id);

-- Sales order lines (Odoo sale.order.line joined to sale.order).
CREATE TABLE IF NOT EXISTS insight.fact_sales_line
(
    tenant        LowCardinality(String),
    company_id    UInt32,
    line_id       UInt64,
    order_id      UInt64,
    order_ref     String,
    order_date    DateTime('Asia/Jakarta'),
    state         LowCardinality(String),        -- draft | sent | sale | cancel
    partner_id    UInt32,
    salesperson   LowCardinality(String),
    product_id    Nullable(UInt32),              -- NULL for section/note lines
    qty           Decimal(18, 3),
    qty_invoiced  Decimal(18, 3),
    price_unit    Decimal(18, 2),
    discount_pct  Decimal(6, 2),
    subtotal      Decimal(18, 2),                -- untaxed, order currency (`currency`)
    tax_amount    Decimal(18, 2),
    total         Decimal(18, 2),
    currency      LowCardinality(String),
    write_date    DateTime64(6, 'UTC'),
    is_deleted    UInt8 DEFAULT 0,
    _loaded_at    DateTime DEFAULT now()
)
ENGINE = ReplacingMergeTree(write_date, is_deleted)
PARTITION BY tenant
ORDER BY (tenant, company_id, line_id);

-- Customer and vendor invoices / credit notes (Odoo account.move, move_type <> entry). Signed amounts in company currency.
CREATE TABLE IF NOT EXISTS insight.fact_invoice
(
    tenant            LowCardinality(String),
    company_id        UInt32,
    move_id           UInt64,
    name              String,
    move_type         LowCardinality(String),    -- out_invoice | out_refund | in_invoice | in_refund
    state             LowCardinality(String),    -- draft | posted | cancel
    payment_state     LowCardinality(String),    -- not_paid | partial | in_payment | paid | reversed
    partner_id        UInt32,
    invoice_date      Nullable(Date),
    invoice_date_due  Nullable(Date),
    amount_untaxed    Decimal(18, 2),
    amount_tax        Decimal(18, 2),
    amount_total      Decimal(18, 2),
    amount_residual   Decimal(18, 2),
    currency          LowCardinality(String),
    write_date        DateTime64(6, 'UTC'),
    is_deleted        UInt8 DEFAULT 0,
    _loaded_at        DateTime DEFAULT now()
)
ENGINE = ReplacingMergeTree(write_date, is_deleted)
PARTITION BY tenant
ORDER BY (tenant, company_id, move_id);

-- Journal items (Odoo account.move.line). balance = debit - credit, company currency.
CREATE TABLE IF NOT EXISTS insight.fact_gl_line
(
    tenant        LowCardinality(String),
    company_id    UInt32,
    line_id       UInt64,
    move_id       UInt64,
    move_name     String,
    move_type     LowCardinality(String),
    parent_state  LowCardinality(String),        -- draft | posted | cancel
    journal_id    UInt32,
    account_id    UInt32,
    partner_id    Nullable(UInt32),
    date          Date,
    debit         Decimal(18, 2),
    credit        Decimal(18, 2),
    balance       Decimal(18, 2),
    write_date    DateTime64(6, 'UTC'),
    is_deleted    UInt8 DEFAULT 0,
    _loaded_at    DateTime DEFAULT now()
)
ENGINE = ReplacingMergeTree(write_date, is_deleted)
PARTITION BY tenant
ORDER BY (tenant, company_id, line_id);

-- ETL bookkeeping: keyset cursor per (tenant, job) and a 90-day run log.
CREATE TABLE IF NOT EXISTS insight.etl_watermark
(
    tenant      LowCardinality(String),
    job         LowCardinality(String),
    write_date  DateTime64(6, 'UTC'),
    last_id     UInt64,
    updated_at  DateTime64(6, 'UTC')
)
ENGINE = ReplacingMergeTree(updated_at)
ORDER BY (tenant, job);

CREATE TABLE IF NOT EXISTS insight.etl_job_run
(
    tenant       LowCardinality(String),
    job          LowCardinality(String),
    run_ts       DateTime64(6, 'UTC'),
    status       LowCardinality(String),         -- ok | error | skipped
    rows         UInt64,
    duration_ms  UInt64,
    error        String DEFAULT '',
    _loaded_at   DateTime DEFAULT now()
)
ENGINE = MergeTree
PARTITION BY toYYYYMM(run_ts)
ORDER BY (tenant, job, run_ts)
TTL toDateTime(run_ts) + INTERVAL 90 DAY
SETTINGS ttl_only_drop_parts = 1;
