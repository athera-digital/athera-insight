# Progress

## Current
**Done:**
- 2026-12-08 ClickHouse DDL: `infra/clickhouse/init/01-schema.sql` (dims company/partner/product/gl_account, facts sales_line/invoice/gl_line, etl_watermark/job_run; `tenant` first key, ReplacingMergeTree(write_date, is_deleted), partition per tenant) + `02-views.sql` (v_sales_daily, v_open_invoices, v_pl_monthly); `make test` asserts them on a throwaway ClickHouse.
- 2026-12-08 repo `athera-digital/athera-insight` created (public), main + staging pushed.
- 2026-12-08 scaffold from the standard kit: web (Next.js placeholder page), etl (entrypoint + test), ClickHouse limits, CI/deploy/Dependabot.

**In progress:**
- —

**Next:**
1. Repo standard: `main` protection with check `ci` (after this PR's CI is green), environments staging/production, secrets `VPS_*` (owner), variable `APP=app-insight` (after the VPS slot exists).
2. ETL core (runner, watermark, sink from efn `services/etl/efn_etl`) + jobs: sales (`sale_order_line`), invoices (`account_move`), GL (`account_move_line`); sources list per tenant — check: pytest + load from a local Odoo dump.
3. Web: shell, ChartCard/EChart/DataTable/FilterBar, ClickHouse client, pages Sales / Receivables / P&L — check: smoke test + page queries with tenant filter.
4. SSO: Odoo addon (in `athera-odoo-shared`, so Athera ERP and client Odoo both get it) issuing an HMAC token → `POST /sso` → session cookie with tenant — check: tests on both sides.
5. VPS: ClickHouse platform service (athera-infra), read-only Postgres roles for `athera_erp` + `demo_prod`, `make app-new APP=insight`, compose with web+etl, deploy `v0.1.0` — check: `curl -sI https://insight.athera-digital.com` 200.

**Blockers / questions:**
- —

## History (last 3 sessions)
