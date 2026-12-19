-- Phase 4.4b FnB vertical (athera_fnb): PBJT recap and food cost, as athera.fnb.report (pbjt_monthly, food_cost).
-- Tenants without athera_fnb keep dim_fnb_tax empty (the ETL job is skipped); fact_fnb_menu_cost needs mrp kit BoMs.

-- Taxes of a journal item (Odoo account.move.line tax_ids): base lines carry the taxes computed on them.
ALTER TABLE insight.fact_gl_line ADD COLUMN IF NOT EXISTS tax_ids Array(UInt32) DEFAULT [] AFTER tax_line_id;

-- PBJT flag per tax (athera_fnb account.tax.athera_is_pbjt).
CREATE TABLE IF NOT EXISTS insight.dim_fnb_tax
(
    tenant        LowCardinality(String),
    tax_id        UInt32,
    company_id    UInt32,
    is_pbjt       UInt8,
    write_date    DateTime64(6, 'UTC'),
    is_deleted    UInt8 DEFAULT 0,
    _loaded_at    DateTime DEFAULT now()
)
ENGINE = ReplacingMergeTree(write_date, is_deleted)
PARTITION BY tenant
ORDER BY (tenant, tax_id);

-- Current cost of one menu item (kit BoM) per company, from the components' cost; price = the item's sales price.
-- row_id = bom_id × 100000 + company_id.
CREATE TABLE IF NOT EXISTS insight.fact_fnb_menu_cost
(
    tenant           LowCardinality(String),
    company_id       UInt32,
    row_id           UInt64,
    bom_id           UInt32,
    product_tmpl_id  UInt32,
    product_name     String,
    price            Decimal(18, 2),
    cost             Decimal(18, 2),
    write_date       DateTime64(6, 'UTC'),
    is_deleted       UInt8 DEFAULT 0,
    _loaded_at       DateTime DEFAULT now()
)
ENGINE = ReplacingMergeTree(write_date, is_deleted)
PARTITION BY tenant
ORDER BY (tenant, company_id, row_id);

-- PBJT per month (posted entries, credit side positive): base = lines taxed with a PBJT tax, tax = PBJT tax lines.
CREATE OR REPLACE VIEW insight.v_pbjt_monthly AS
SELECT
    g.tenant                                                     AS tenant,
    g.company_id                                                 AS company_id,
    toStartOfMonth(g.date)                                       AS month,
    -sumIf(g.balance, hasAny(g.tax_ids, p.ids))                  AS base,
    -sumIf(g.balance, has(p.ids, ifNull(g.tax_line_id, 0)))      AS tax
FROM insight.fact_gl_line AS g FINAL
INNER JOIN (SELECT tenant, groupArray(tax_id) AS ids FROM insight.dim_fnb_tax FINAL WHERE is_pbjt = 1 GROUP BY tenant) AS p
    ON p.tenant = g.tenant
WHERE g.parent_state = 'posted'
  AND (hasAny(g.tax_ids, p.ids) OR has(p.ids, ifNull(g.tax_line_id, 0)))
GROUP BY tenant, company_id, month;

-- Sales and cost of goods sold per month (posted entries; account types income and expense_direct_cost, as
-- food_cost()): food cost % = cogs / sales.
CREATE OR REPLACE VIEW insight.v_food_cost_monthly AS
SELECT
    g.tenant                                                     AS tenant,
    g.company_id                                                 AS company_id,
    toStartOfMonth(g.date)                                       AS month,
    -sumIf(g.balance, a.account_type = 'income')                 AS sales,
    sumIf(g.balance, a.account_type = 'expense_direct_cost')     AS cogs
FROM insight.fact_gl_line AS g FINAL
INNER JOIN (
    SELECT tenant, account_id, account_type FROM insight.dim_gl_account FINAL
    WHERE account_type IN ('income', 'expense_direct_cost')
) AS a ON a.tenant = g.tenant AND a.account_id = g.account_id
WHERE g.parent_state = 'posted'
  -- FnB companies only (those with a PBJT tax, made by the athera_fnb setup), as the Odoo report is per FnB company.
  AND (g.tenant, g.company_id) IN (
      SELECT tenant, company_id FROM insight.dim_fnb_tax FINAL WHERE is_pbjt = 1 AND is_deleted = 0
  )
GROUP BY tenant, company_id, month;
