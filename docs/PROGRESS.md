# Progress

## Current
**Done:**
- 2026-12-08 scaffold from the standard kit: web (Next.js placeholder page), etl (entrypoint + test), ClickHouse limits, CI/deploy/Dependabot.

**In progress:**
- —

**Next:**
1. Create GitHub repo `athera-digital/athera-insight` (public), push, repo standard (staging branch, `main` protection with check `ci`, environments, secrets) — check: CI green.
2. ClickHouse DDL with `tenant` (port efn `infra/clickhouse/init/01`, `04`, GL part of `03`) — check: `make up` + tables exist.
3. ETL core (runner, watermark, sink from efn `services/etl/efn_etl`) + jobs: sales (`sale_order_line`), invoices (`account_move`), GL (`account_move_line`); sources list per tenant — check: pytest + load from a local Odoo dump.
4. Web: shell, ChartCard/EChart/DataTable/FilterBar, ClickHouse client, pages Sales / Receivables / P&L — check: smoke test + page queries with tenant filter.
5. SSO: Odoo addon (in `athera-odoo-shared`, so Athera ERP and client Odoo both get it) issuing an HMAC token → `POST /sso` → session cookie with tenant — check: tests on both sides.
6. VPS: ClickHouse platform service (athera-infra), read-only Postgres roles for `athera_erp` + `demo_prod`, `make app-new APP=insight`, compose with web+etl, deploy `v0.1.0` — check: `curl -sI https://insight.athera-digital.com` 200.

**Blockers / questions:**
- —

## History (last 3 sessions)
