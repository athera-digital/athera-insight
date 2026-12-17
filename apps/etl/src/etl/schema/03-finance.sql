-- Phase 4.3 finance dashboards: tax per journal item, move reference, taxes; cash/bank and tax views.

ALTER TABLE insight.fact_gl_line ADD COLUMN IF NOT EXISTS move_ref String DEFAULT '' AFTER move_name;
ALTER TABLE insight.fact_gl_line ADD COLUMN IF NOT EXISTS tax_line_id Nullable(UInt32) AFTER balance;

-- Taxes (Odoo account.tax). type_tax_use: sale | purchase | none.
CREATE TABLE IF NOT EXISTS insight.dim_tax
(
    tenant        LowCardinality(String),
    tax_id        UInt32,
    company_id    UInt32,
    name          String,
    type_tax_use  LowCardinality(String),
    amount        Decimal(10, 4),
    write_date    DateTime64(6, 'UTC'),
    is_deleted    UInt8 DEFAULT 0,
    _loaded_at    DateTime DEFAULT now()
)
ENGINE = ReplacingMergeTree(write_date, is_deleted)
PARTITION BY tenant
ORDER BY (tenant, tax_id);

-- Cash and bank movements per day and account (account_type asset_cash, posted entries). Transfers between two
-- cash accounts show on both. Balance at a date = sum(net) up to that date.
CREATE OR REPLACE VIEW insight.v_cash_daily AS
SELECT
    g.tenant          AS tenant,
    g.company_id      AS company_id,
    g.date            AS day,
    g.account_id      AS account_id,
    a.code            AS account_code,
    a.name            AS account_name,
    sum(g.debit)      AS inflow,
    sum(g.credit)     AS outflow,
    sum(g.balance)    AS net
FROM insight.fact_gl_line AS g FINAL
INNER JOIN (SELECT tenant, account_id, code, name FROM insight.dim_gl_account FINAL WHERE account_type = 'asset_cash') AS a
    ON a.tenant = g.tenant AND a.account_id = g.account_id
WHERE g.parent_state = 'posted'
GROUP BY tenant, company_id, day, account_id, account_code, account_name;

-- Taxes per month (posted entries). kind: keluaran = sales taxes (tax lines of type_tax_use 'sale'), masukan =
-- purchase taxes, lain = other tax lines, pph_final = PPh Final UMKM recorded by athera_l10n_id_pph_final (payable line of entries with ref
-- "PPh Final UMKM YYYY-MM"). amount > 0 = tax owed (keluaran, pph_final) or claimable (masukan); refunds reduce it.
CREATE OR REPLACE VIEW insight.v_tax_monthly AS
SELECT
    g.tenant                                                         AS tenant,
    g.company_id                                                     AS company_id,
    toStartOfMonth(g.date)                                           AS month,
    multiIf(startsWith(g.move_ref, 'PPh Final UMKM '), 'pph_final',
            t.type_tax_use = 'sale', 'keluaran', t.type_tax_use = 'purchase', 'masukan', 'lain') AS kind,
    if(kind = 'pph_final', 'PPh Final UMKM', t.name)                 AS tax_name,
    sum(if(kind = 'masukan', g.balance, -g.balance))                 AS amount
FROM insight.fact_gl_line AS g FINAL
LEFT JOIN (SELECT tenant, tax_id, name, type_tax_use FROM insight.dim_tax FINAL) AS t
    ON t.tenant = g.tenant AND t.tax_id = g.tax_line_id
WHERE g.parent_state = 'posted'
  AND (g.tax_line_id IS NOT NULL OR (startsWith(g.move_ref, 'PPh Final UMKM ') AND g.credit > 0))
GROUP BY tenant, company_id, month, kind, tax_name;
