#!/bin/sh
# DDL test: apply init/*.sql twice (idempotency), load the fixture, assert the views. Runs inside the ClickHouse container.
set -eu
q() { clickhouse-client --multiquery "$@"; }
for pass in 1 2; do for f in /init/*.sql; do q < "$f"; done; done
q < /test/fixture.sql

check() {  # check <description> <expected> <query>
  got=$(clickhouse-client -q "$3")
  if [ "$got" = "$2" ]; then echo "ok   $1"; else echo "FAIL $1: expected '$2', got '$got'"; exit 1; fi
}
check "sales: newest version only, draft and deleted lines excluded" "1	2	2000" \
  "SELECT orders, qty, revenue FROM insight.v_sales_daily WHERE tenant = 't1'"
check "sales: category from dim_product" "Services" \
  "SELECT category FROM insight.v_sales_daily WHERE tenant = 't1'"
check "sales: tenants are separate" "90" \
  "SELECT revenue FROM insight.v_sales_daily WHERE tenant = 't2'"
check "open invoices: paid one excluded, aging + partner" "INV/2026/0001	receivable	PT Contoh	1110	90+" \
  "SELECT name, side, partner_name, amount_residual, aging_bucket FROM insight.v_open_invoices WHERE tenant = 't1'"
check "p&l: posted income/expense only, sign (expense 300 + PPh Final 5)" "income	1000
expense	-305" \
  "SELECT internal_group, amount FROM insight.v_pl_monthly WHERE tenant = 't1' ORDER BY amount DESC"
check "cash: posted asset_cash lines only, per day" "2026-02-01	1110	0	1110
2026-02-03	0	300	-300" \
  "SELECT day, inflow, outflow, net FROM insight.v_cash_daily WHERE tenant = 't1' ORDER BY day"
check "tax: keluaran net of refund, masukan, pph final payable line only" "keluaran	PPN 11%	99
masukan	PPN 11% (beli)	33
pph_final	PPh Final UMKM	5" \
  "SELECT kind, tax_name, amount FROM insight.v_tax_monthly WHERE tenant = 't1' ORDER BY kind"
check "pos: paid/posted only, newest line version, local hour, refund nets" "2026-03-01	10	150	166.5	1
2026-03-01	19	-20	-22.2	1" \
  "SELECT day, hour, revenue, total, orders FROM insight.v_pos_hourly WHERE tenant = 't1' ORDER BY hour"
check "pos payments: per method, change nets cash, draft order excluded" "QRIS (statis)	bank	100	1
Tunai	cash	66.5	1" \
  "SELECT method_name, method_type, amount, payments FROM insight.v_pos_payment_daily WHERE tenant = 't1' ORDER BY method_name"
check "stock: owned only, qty x cost, last outgoing move (internal transfers ignored)" "30	Kopi susu	15	37.5	2026-03-02 09:00:00
32	Gula aren	4	40	\N" \
  "SELECT product_id, product_name, quantity, value, last_out FROM insight.v_stock_on_hand WHERE tenant = 't1' ORDER BY product_id"
check "pbjt: base = lines taxed with PBJT, tax = PBJT tax lines, draft excluded" "2026-05-01	200	20" \
  "SELECT month, base, tax FROM insight.v_pbjt_monthly WHERE tenant = 't3'"
check "food cost: income vs expense_direct_cost, posted only, FnB (PBJT) companies only" "1	2026-05-01	250	75" \
  "SELECT company_id, month, sales, cogs FROM insight.v_food_cost_monthly WHERE tenant = 't3' AND month = '2026-05-01'"
check "menu cost: newest version" "Nasi goreng	25000	8000" \
  "SELECT product_name, price, cost FROM insight.fact_fnb_menu_cost FINAL WHERE tenant = 't3'"
check "ppn digunggung: rows per day/code, 11/12 rounding, left-out lines, stlg (07/08 keep VAT as the module)" "2026-04-01	08	300	300	36	0	0
2026-04-01	Normal	1501	1376	165	0	165.11
2026-04-02	Normal	1000	1000	120	200	120" \
  "SELECT day, trx_code, base, other_base, vat, stlg, booked_tax FROM insight.v_ppn_digunggung WHERE tenant = 't4' ORDER BY day, trx_code"
check "3pl billing: newest version, cancelled/no-invoice/deleted left out, owner name" "1	PT Pemilik A	INV/1	posted	1000000
2	PT Pemilik B	/	draft	500000" \
  "SELECT billing_id, partner_name, invoice_name, invoice_state, amount_untaxed FROM insight.v_3pl_billing WHERE tenant = 't5' ORDER BY billing_id"
check "3pl snapshot: newest per day, pallet-days" "PT Pemilik A	8	2.7" \
  "SELECT partner_name, sum(pallets), sum(volume) FROM insight.v_3pl_snapshot WHERE tenant = 't5' GROUP BY partner_name"
check "laundry: open tickets, newest version, late, unclaimed per company limit (default 14), whole days waiting" "L/1	Bu Sari	washing	1	0	0
L/2	Bu Sari	ironing	0	0	0
L/3	Bu Sari	ready	0	1	11
L/4	Bu Sari	ready	0	0	12
L/7	Bu Sari	ready	0	0	2" \
  "SELECT ticket, partner_name, state, is_late, is_unclaimed, days_waiting FROM insight.v_laundry_open WHERE tenant = 't6' ORDER BY ticket"
check "purchase: confirmed orders, newest version, open value pro rata, late = Odoo late-receipt rule" "P1	CV Pemasok A	2026-03-05 09:00:00	1500	600	1	1
P2	PT Pemasok B	2026-04-10 09:00:00	200	200	1	0
P3	CV Pemasok A	2026-04-01 10:00:00	300	0	0	0
P6	PT Pemasok B	2026-04-02 10:00:00	90	90	1	0" \
  "SELECT order_ref, vendor, date_approve, amount, amount_open, to_receive, is_late FROM insight.v_purchase_order WHERE tenant = 't7' ORDER BY order_ref"
check "hr: newest version, names, archived without departure and deleted left out" "1	Dapur	Koki	1	2025-06-01	\\N
2	Kasir & Pelayan	Kasir	0	2025-09-01	2026-02-15
3		Kasir	1	2026-03-01	\\N
6	Kasir & Pelayan	Kasir	1	2025-01-01	2099-01-31" \
  "SELECT employee_id, department, job, employed, date_joined, date_left FROM insight.v_hr_employee WHERE tenant = 't8' ORDER BY employee_id"
echo "all checks passed"
