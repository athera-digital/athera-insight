// The only SQL the web app sends. Every query is scoped by {tenant:String} and, where it reads company_id, by
// {cids:Array(UInt32)} (the companies the Odoo user may access); lib/clickhouse.ts fills both from the session and the
// test asserts them. Other parameters come from lib/filters.ts. Empty cids = local dev session only (all companies).

const CIDS = "(empty({cids:Array(UInt32)}) OR has({cids:Array(UInt32)}, company_id))";
const COMPANY = `({company:UInt32} = 0 OR company_id = {company:UInt32}) AND ${CIDS}`;
const SALES_SCOPE = `tenant = {tenant:String} AND ${COMPANY} AND day BETWEEN {from:Date} AND {to:Date}`;

export const QUERIES = {
  companies: `
    SELECT company_id, name FROM insight.dim_company FINAL
    WHERE tenant = {tenant:String} AND ${CIDS} AND is_deleted = 0 ORDER BY company_id LIMIT 100`,

  freshness: `
    SELECT max(run_ts) AS last_ok FROM insight.etl_job_run
    WHERE tenant = {tenant:String} AND status = 'ok'`,

  salesSummary: `
    SELECT sum(subtotal) AS revenue, uniqExact(order_id) AS orders FROM insight.fact_sales_line FINAL
    WHERE tenant = {tenant:String} AND ${COMPANY} AND state = 'sale' AND product_id IS NOT NULL AND is_deleted = 0
      AND toDate(order_date) BETWEEN {from:Date} AND {to:Date}`,

  salesByDay: `
    SELECT day, sum(revenue) AS revenue FROM insight.v_sales_daily
    WHERE ${SALES_SCOPE} GROUP BY day ORDER BY day LIMIT 10000`,

  salesByCategory: `
    SELECT category, sum(revenue) AS revenue FROM insight.v_sales_daily
    WHERE ${SALES_SCOPE} GROUP BY category ORDER BY revenue DESC LIMIT 1000`,

  salesBySalesperson: `
    SELECT salesperson, sum(revenue) AS revenue FROM insight.v_sales_daily
    WHERE ${SALES_SCOPE} GROUP BY salesperson ORDER BY revenue DESC LIMIT 1000`,

  agingBuckets: `
    SELECT aging_bucket, count() AS invoices, sum(amount_residual) * if({side:String} = 'payable', -1, 1) AS residual
    FROM insight.v_open_invoices
    WHERE tenant = {tenant:String} AND ${COMPANY} AND side = {side:String} GROUP BY aging_bucket`,

  openInvoices: `
    SELECT company_id, name, partner_name, invoice_date, invoice_date_due, days_overdue, aging_bucket,
           amount_total * if({side:String} = 'payable', -1, 1) AS total,
           amount_residual * if({side:String} = 'payable', -1, 1) AS residual
    FROM insight.v_open_invoices
    WHERE tenant = {tenant:String} AND ${COMPANY} AND side = {side:String}
    ORDER BY days_overdue DESC, residual DESC LIMIT 200`,

  pnlMonthly: `
    SELECT month, internal_group, sum(amount) AS amount FROM insight.v_pl_monthly
    WHERE tenant = {tenant:String} AND ${COMPANY} AND month BETWEEN toStartOfMonth({from:Date}) AND {to:Date}
    GROUP BY month, internal_group ORDER BY month LIMIT 10000`,

  pnlAccounts: `
    SELECT internal_group, account_code, account_name, sum(amount) AS amount FROM insight.v_pl_monthly
    WHERE tenant = {tenant:String} AND ${COMPANY} AND month BETWEEN toStartOfMonth({from:Date}) AND {to:Date}
    GROUP BY internal_group, account_code, account_name
    ORDER BY internal_group DESC, account_code LIMIT 2000`,

  // Cash and bank (v_cash_daily): opening = before {from}, closing = up to {to}.
  cashSummary: `
    SELECT sumIf(net, day < {from:Date}) AS opening, sumIf(inflow, day >= {from:Date}) AS inflow,
           sumIf(outflow, day >= {from:Date}) AS outflow, sum(net) AS closing
    FROM insight.v_cash_daily WHERE tenant = {tenant:String} AND ${COMPANY} AND day <= {to:Date}`,

  cashByDay: `
    SELECT day, sum(inflow) AS inflow, sum(outflow) AS outflow, sum(net) AS net FROM insight.v_cash_daily
    WHERE tenant = {tenant:String} AND ${COMPANY} AND day BETWEEN {from:Date} AND {to:Date}
    GROUP BY day ORDER BY day LIMIT 10000`,

  cashByAccount: `
    SELECT account_code, account_name, sumIf(inflow, day >= {from:Date}) AS inflow,
           sumIf(outflow, day >= {from:Date}) AS outflow, sum(net) AS balance
    FROM insight.v_cash_daily WHERE tenant = {tenant:String} AND ${COMPANY} AND day <= {to:Date}
    GROUP BY account_code, account_name ORDER BY account_code LIMIT 1000`,

  // Taxes (v_tax_monthly): kind keluaran | masukan | lain | pph_final.
  taxMonthly: `
    SELECT month, kind, sum(amount) AS amount FROM insight.v_tax_monthly
    WHERE tenant = {tenant:String} AND ${COMPANY} AND month BETWEEN toStartOfMonth({from:Date}) AND {to:Date}
    GROUP BY month, kind ORDER BY month LIMIT 10000`,

  taxByName: `
    SELECT kind, tax_name, sum(amount) AS amount FROM insight.v_tax_monthly
    WHERE tenant = {tenant:String} AND ${COMPANY} AND month BETWEEN toStartOfMonth({from:Date}) AND {to:Date}
    GROUP BY kind, tax_name ORDER BY kind, tax_name LIMIT 1000`,
} as const;

export type QueryName = keyof typeof QUERIES;
