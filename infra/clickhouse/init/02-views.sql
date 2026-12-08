-- Dashboard views. All read FINAL, so overlap-window reloads and deletes are already resolved.
-- Every query from the web app must still filter by tenant (session), see CLAUDE.md.

-- Confirmed sales per day (Odoo 17+: confirmed orders have state 'sale'; 'done' no longer exists).
CREATE OR REPLACE VIEW insight.v_sales_daily AS
SELECT
    s.tenant                      AS tenant,
    s.company_id                  AS company_id,
    toDate(s.order_date)          AS day,
    s.salesperson                 AS salesperson,
    ifNull(p.category, '')        AS category,
    sum(s.qty)                    AS qty,
    sum(s.subtotal)               AS revenue,
    sum(s.tax_amount)             AS tax,
    uniqExact(s.order_id)         AS orders
FROM insight.fact_sales_line AS s FINAL
LEFT JOIN (SELECT tenant, product_id, category FROM insight.dim_product FINAL) AS p
    ON p.tenant = s.tenant AND p.product_id = s.product_id
WHERE s.state = 'sale' AND s.product_id IS NOT NULL
GROUP BY tenant, company_id, day, salesperson, category;

-- Open posted invoices with aging (customer: out_*, vendor: in_*). days_overdue < 0 = not yet due.
CREATE OR REPLACE VIEW insight.v_open_invoices AS
SELECT
    i.tenant                                               AS tenant,
    i.company_id                                           AS company_id,
    i.move_id                                              AS move_id,
    i.name                                                 AS name,
    if(startsWith(i.move_type, 'out_'), 'receivable', 'payable') AS side,
    i.partner_id                                           AS partner_id,
    ifNull(pt.name, '')                                    AS partner_name,
    i.invoice_date                                         AS invoice_date,
    i.invoice_date_due                                     AS invoice_date_due,
    i.amount_total                                         AS amount_total,
    i.amount_residual                                      AS amount_residual,
    dateDiff('day', ifNull(i.invoice_date_due, i.invoice_date), toDate(now('Asia/Jakarta'))) AS days_overdue,
    multiIf(days_overdue <= 0, 'current', days_overdue <= 30, '1-30', days_overdue <= 60, '31-60',
            days_overdue <= 90, '61-90', '90+')            AS aging_bucket
FROM insight.fact_invoice AS i FINAL
LEFT JOIN (SELECT tenant, partner_id, name FROM insight.dim_partner FINAL) AS pt
    ON pt.tenant = i.tenant AND pt.partner_id = i.partner_id
WHERE i.state = 'posted' AND i.payment_state IN ('not_paid', 'partial') AND i.amount_residual != 0;

-- Profit and loss per month and account (posted entries only). amount > 0 = income, < 0 = expense.
CREATE OR REPLACE VIEW insight.v_pl_monthly AS
SELECT
    g.tenant                  AS tenant,
    g.company_id              AS company_id,
    toStartOfMonth(g.date)    AS month,
    a.internal_group          AS internal_group,
    a.account_type            AS account_type,
    g.account_id              AS account_id,
    a.code                    AS account_code,
    a.name                    AS account_name,
    -sum(g.balance)           AS amount
FROM insight.fact_gl_line AS g FINAL
INNER JOIN (SELECT tenant, account_id, code, name, account_type, internal_group FROM insight.dim_gl_account FINAL) AS a
    ON a.tenant = g.tenant AND a.account_id = g.account_id
WHERE g.parent_state = 'posted' AND a.internal_group IN ('income', 'expense')
GROUP BY tenant, company_id, month, internal_group, account_type, account_id, account_code, account_name;
