// The only SQL the web app sends. Every query is scoped by {tenant:String} and, where it reads company_id, by
// {cids:Array(UInt32)} (the companies the Odoo user may access); lib/clickhouse.ts fills both from the session and the
// test asserts them. Other parameters come from lib/filters.ts. Empty cids = local dev session only (all companies).

const CIDS = "(empty({cids:Array(UInt32)}) OR has({cids:Array(UInt32)}, company_id))";
const COMPANY = `({company:UInt32} = 0 OR company_id = {company:UInt32}) AND ${CIDS}`;
const SLOW = "quantity > 0 AND (last_out IS NULL OR last_out < now() - INTERVAL 90 DAY)";
const SALES_SCOPE = `tenant = {tenant:String} AND ${COMPANY} AND day BETWEEN {from:Date} AND {to:Date}`;

export const QUERIES = {
  companies: `
    SELECT company_id, name FROM insight.dim_company FINAL
    WHERE tenant = {tenant:String} AND ${CIDS} AND is_deleted = 0 ORDER BY company_id LIMIT 100`,

  // Industry modules installed for this tenant (lib/roles.ts VERTICALS): athera_<vertical> in Odoo.
  verticals: `
    SELECT substring(name, 8) AS vertical FROM insight.dim_module FINAL
    WHERE tenant = {tenant:String} AND is_deleted = 0 AND state = 'installed' AND name IN ('athera_fnb', 'athera_retail', 'athera_3pl', 'athera_laundry')
    LIMIT 10`,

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

  // Point of Sale (v_pos_hourly, v_pos_payment_daily): paid and posted orders, local (Jakarta) day and hour.
  posSummary: `
    SELECT sum(revenue) AS revenue, sum(total) AS total, sum(orders) AS orders FROM insight.v_pos_hourly
    WHERE ${SALES_SCOPE}`,

  posByDay: `
    SELECT day, sum(revenue) AS revenue FROM insight.v_pos_hourly
    WHERE ${SALES_SCOPE} GROUP BY day ORDER BY day LIMIT 10000`,

  posByHour: `
    SELECT hour, sum(revenue) AS revenue, sum(orders) AS orders FROM insight.v_pos_hourly
    WHERE ${SALES_SCOPE} GROUP BY hour ORDER BY hour LIMIT 24`,

  posByMethod: `
    SELECT method_name, sum(amount) AS amount, sum(payments) AS payments FROM insight.v_pos_payment_daily
    WHERE ${SALES_SCOPE} GROUP BY method_name ORDER BY amount DESC LIMIT 100`,

  // Stock on hand (v_stock_on_hand): owned stock now, slow = no outgoing move in the last 90 days. Output aliases
  // differ from the view's columns: ClickHouse resolves an alias before a column, also in WHERE.
  stockSummary: `
    SELECT sum(value) AS stock_value, countIf(quantity > 0) AS products,
           countIf(${SLOW}) AS slow_products, sumIf(value, ${SLOW}) AS slow_value
    FROM insight.v_stock_on_hand WHERE tenant = {tenant:String} AND ${COMPANY}`,

  stockByCategory: `
    SELECT category, sum(value) AS value FROM insight.v_stock_on_hand
    WHERE tenant = {tenant:String} AND ${COMPANY} AND quantity > 0
    GROUP BY category ORDER BY value DESC LIMIT 1000`,

  stockSlow: `
    SELECT default_code, product_name, category, sum(quantity) AS qty, sum(value) AS stock_value,
           toDate(max(last_out)) AS last_out_day
    FROM insight.v_stock_on_hand WHERE tenant = {tenant:String} AND ${COMPANY} AND ${SLOW}
    GROUP BY default_code, product_name, category ORDER BY stock_value DESC LIMIT 200`,

  // FnB (athera_fnb): PBJT per month (v_pbjt_monthly), food cost = COGS / sales (v_food_cost_monthly), current
  // menu cost per kit BoM (fact_fnb_menu_cost).
  pbjtMonthly: `
    SELECT month, sum(base) AS base, sum(tax) AS tax FROM insight.v_pbjt_monthly
    WHERE tenant = {tenant:String} AND ${COMPANY} AND month BETWEEN toStartOfMonth({from:Date}) AND {to:Date}
    GROUP BY month ORDER BY month LIMIT 1000`,

  foodCostMonthly: `
    SELECT month, sum(sales) AS sales, sum(cogs) AS cogs FROM insight.v_food_cost_monthly
    WHERE tenant = {tenant:String} AND ${COMPANY} AND month BETWEEN toStartOfMonth({from:Date}) AND {to:Date}
    GROUP BY month ORDER BY month LIMIT 1000`,

  menuCost: `
    SELECT product_name, price, cost, if(price > 0, round(toFloat64(cost) / toFloat64(price) * 100, 2), 0) AS food_cost_pct
    FROM insight.fact_fnb_menu_cost FINAL
    WHERE tenant = {tenant:String} AND ${COMPANY} AND is_deleted = 0
    ORDER BY food_cost_pct DESC, product_name LIMIT 500`,

  // Retail (athera_retail): PPN digunggung of POS receipts not singly invoiced (v_ppn_digunggung rows, rounded like
  // the module's recap), and what the recap leaves out.
  ppnDigunggungMonthly: `
    SELECT toStartOfMonth(day) AS month, sum(base) AS base, sum(other_base) AS other_base, sum(vat) AS vat,
           sum(stlg) AS stlg, sum(booked_tax) AS booked_tax
    FROM insight.v_ppn_digunggung
    WHERE tenant = {tenant:String} AND ${COMPANY} AND day BETWEEN {from:Date} AND {to:Date}
    GROUP BY month ORDER BY month LIMIT 1000`,

  ppnDigunggungByShop: `
    SELECT shop, trx_code, good_service, sum(base) AS base, sum(other_base) AS other_base, sum(vat) AS vat,
           sum(booked_tax) AS booked_tax
    FROM insight.v_ppn_digunggung
    WHERE tenant = {tenant:String} AND ${COMPANY} AND day BETWEEN {from:Date} AND {to:Date}
    GROUP BY shop, trx_code, good_service ORDER BY shop, trx_code, good_service LIMIT 1000`,

  ppnDigunggungLeftOut: `
    SELECT uniqExactIf(order_id, invoiced = 1) AS invoiced_orders,
           uniqExactIf(order_id, invoiced = 0 AND trx_code = '') AS collector_orders
    FROM insight.fact_retail_pos_line FINAL
    WHERE tenant = {tenant:String} AND ${COMPANY} AND is_deleted = 0 AND state IN ('paid', 'done')
      AND toDate(order_date) BETWEEN {from:Date} AND {to:Date}`,

  // 3PL (athera_3pl): monthly billings per owner as the module's Tagihan list (amount = invoice untaxed; cancelled
  // and deleted invoices left out), and the daily snapshots storage is billed from. Month = the billing's period.
  tplBillingMonthly: `
    SELECT toStartOfMonth(date_from) AS month, sumIf(amount_untaxed, invoice_state = 'posted') AS posted,
           sumIf(amount_untaxed, invoice_state = 'draft') AS draft
    FROM insight.v_3pl_billing
    WHERE tenant = {tenant:String} AND ${COMPANY} AND date_from BETWEEN {from:Date} AND {to:Date}
    GROUP BY month ORDER BY month LIMIT 1000`,

  tplBillings: `
    SELECT partner_name, contract_name, date_from, date_to, invoice_name, invoice_state, amount_untaxed
    FROM insight.v_3pl_billing
    WHERE tenant = {tenant:String} AND ${COMPANY} AND date_from BETWEEN {from:Date} AND {to:Date}
    ORDER BY date_from DESC, partner_name, contract_name LIMIT 500`,

  tplStorageByOwner: `
    SELECT partner_name, count() AS days, sum(pallets) AS pallet_days, sum(volume) AS m3_days,
           argMax(pallets, date) AS last_pallets, argMax(volume, date) AS last_volume, max(date) AS last_date
    FROM insight.v_3pl_snapshot
    WHERE tenant = {tenant:String} AND ${COMPANY} AND date BETWEEN {from:Date} AND {to:Date}
    GROUP BY partner_id, partner_name ORDER BY pallet_days DESC, partner_name LIMIT 500`,

  // Procurement: confirmed purchase orders (v_purchase_order, company currency, tax excluded). Spend by order date
  // (date_approve); open = not fully received now, whatever the period; late = Odoo's "Late Receipts" filter.
  purchaseMonthly: `
    SELECT toStartOfMonth(date_approve) AS month, sum(amount) AS spend, count() AS orders
    FROM insight.v_purchase_order
    WHERE tenant = {tenant:String} AND ${COMPANY} AND toDate(date_approve) BETWEEN {from:Date} AND {to:Date}
    GROUP BY month ORDER BY month LIMIT 1000`,

  purchaseByVendor: `
    SELECT vendor, count() AS orders, sum(amount) AS spend
    FROM insight.v_purchase_order
    WHERE tenant = {tenant:String} AND ${COMPANY} AND toDate(date_approve) BETWEEN {from:Date} AND {to:Date}
    GROUP BY partner_id, vendor ORDER BY spend DESC, vendor LIMIT 500`,

  purchaseOpen: `
    SELECT order_ref, vendor, date_approve, date_planned, amount, amount_open, is_late
    FROM insight.v_purchase_order
    WHERE tenant = {tenant:String} AND ${COMPANY} AND to_receive
    ORDER BY is_late DESC, date_planned, order_ref LIMIT 500`,

  // HR (Odoo hr, no personal data in the mart): employed now = Odoo's Employees list (active), per department/job.
  // Per month (at most the last 60 months of the period): joiners / leavers by date, headcount at month end (or today
  // for the current month) = joined by then and not left before; archived employees without a departure are left out.
  hrNow: `
    SELECT department, job, count() AS employees
    FROM insight.v_hr_employee
    WHERE tenant = {tenant:String} AND ${COMPANY} AND employed
    GROUP BY department_id, department, job_id, job ORDER BY department, job LIMIT 1000`,

  hrMonthly: `
    WITH toStartOfMonth({to:Date}) AS last,
      greatest(toStartOfMonth({from:Date}), addMonths(last, -59)) AS first
    SELECT month, least(toLastDayOfMonth(month), toDate(now('Asia/Jakarta'))) AS day_end,
      countIf(date_joined <= day_end AND (date_left IS NULL OR date_left >= day_end)) AS headcount,
      countIf(toStartOfMonth(date_joined) = month) AS joiners,
      countIf(date_left IS NOT NULL AND toStartOfMonth(date_left) = month) AS leavers
    FROM insight.v_hr_employee
    ARRAY JOIN arrayMap(i -> addMonths(first, i), range(toUInt32(dateDiff('month', first, last) + 1))) AS month
    WHERE tenant = {tenant:String} AND ${COMPANY}
    GROUP BY month, day_end ORDER BY month LIMIT 60`,

  // Laundry (athera_laundry): open tickets now per stage, late (past the promised time) and unclaimed (ready longer
  // than the company's limit, as the module's Belum diambil list); tickets received per day in the period.
  laundryStages: `
    SELECT state, count() AS tickets, sum(weight_kg) AS kg, sum(item_count) AS items, countIf(is_late) AS late,
           countIf(is_unclaimed) AS unclaimed
    FROM insight.v_laundry_open
    WHERE tenant = {tenant:String} AND ${COMPANY}
    GROUP BY state LIMIT 10`,

  laundryAttention: `
    SELECT ticket, partner_name, service_level, state, date_promised, date_ready, days_waiting, is_late, is_unclaimed
    FROM insight.v_laundry_open
    WHERE tenant = {tenant:String} AND ${COMPANY} AND (is_late OR is_unclaimed)
    ORDER BY is_unclaimed DESC, ifNull(date_ready, date_promised), ticket LIMIT 500`,

  laundryReceivedDaily: `
    SELECT toDate(date_received) AS day, count() AS tickets, sum(weight_kg) AS kg, sum(item_count) AS items
    FROM insight.fact_laundry_order FINAL
    WHERE tenant = {tenant:String} AND ${COMPANY} AND is_deleted = 0 AND state != 'cancel'
      AND toDate(date_received) BETWEEN {from:Date} AND {to:Date}
    GROUP BY day ORDER BY day LIMIT 1000`,
} as const;

export type QueryName = keyof typeof QUERIES;
