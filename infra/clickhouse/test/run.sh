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
check "p&l: posted income/expense only, sign" "income	1000
expense	-300" \
  "SELECT internal_group, amount FROM insight.v_pl_monthly WHERE tenant = 't1' ORDER BY amount DESC"
echo "all checks passed"
