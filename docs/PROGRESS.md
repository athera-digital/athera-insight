# Progress

## Current
**Done:**
- 2026-12-08 `v0.1.2` deployed (Deploy run 47987734967, owner approved): web+etl on `v0.1.2`, web healthy, `curl -sI https://insight.athera-digital.com` → 307, ETL 0 errors (demo sales_lines 67), no `Date.now` errors in web log.
- 2026-12-08 Demo data: owner ran `demo-seed.sh`, then ETL hit `permission denied` (grants only cover tables existing at install time) → owner re-ran `install.sh demo=demo_prod`; ETL 03:18: demo products 6, sales_lines 67, invoices 30, gl_lines 154, 0 errors. Note added to `demo-seed.sh` (PR #15).
- 2026-12-08 Deployed: `v0.1.1` live (`insight-web-1` healthy, `insight-etl-1` loading tenants `athera` + `demo`, ClickHouse healthy); `curl -sI https://insight.athera-digital.com` → 307 (login). Bug: `/sales` logged Next "Date.now() while prerendering" → PR #14 (`await connection()` in `getSession`); check: v0.1.1 image 2 errors on GET /sales, fixed image 0; `make lint test` pass.
- 2026-12-08 Deploy files: `deploy/insight/compose.yaml` (web: proxy alias `athera-insight` + analytics; etl: analytics + db; read-only rootfs), `install.sh` (role `insight_ro` with SELECT on the ETL tables only, res_users id/partner_id; web.env/etl.env 640 root:deploy; allowlist `insight`; DNS), `odoo-sso.sh` (install addon + tenant/key + admin in group). ETL applies the DDL at start (moved to `apps/etl/src/etl/schema/`). Environments staging/production created (production reviewer, `v*`). Checks: etl `make lint test` 16 passed; ETL image applied the schema twice as `insight_etl` on a ClickHouse with the infra users config (14 statements, 13 tables/views); install.sh SQL twice on a throwaway Postgres: missing tables skipped, res_users.password denied, INSERT/CREATE refused; shellcheck clean.
- 2026-12-08 SSO (web): `POST /sso` verifies the Odoo `ait1` token (`lib/sso.ts`: key per tenant `INSIGHT_SSO_KEY_<SLUG>`, 60 s, one-use jti, aud/iss) → signed httpOnly cookie `insight_session` (8 h, `INSIGHT_SESSION_SECRET`, Secure behind HTTPS); `POST /logout`; queries also scoped to the user's companies `{cids:Array(UInt32)}`; `INSIGHT_DEV_TENANT` ignored in production. Odoo side: athera-odoo-shared #4 (`athera_insight`). Checks: `make lint test` (10 node tests incl. the shared vector, tamper/expiry/replay, cids in every company query; smoke `/ 200`); e2e local Odoo 20 → production image: 303 + cookie, dashboards 200, replay → /login, no cookie → redirect without data, single-company user sees receivables 53.837 (= PG company 1) instead of 110.016.
- 2026-12-08 Web dashboard (`apps/web`): pages Penjualan `/sales`, Piutang & utang `/receivables`, Laba rugi `/pnl` (tiles, ECharts line/bars with table view, GET filter bar: periode/perusahaan/jenis), named query catalog over ClickHouse HTTP with `{tenant:String}` from the session only, freshness badge from `etl_job_run`, light/dark tokens from the validated dataviz palette. Session = `INSIGHT_DEV_TENANT` until SSO. Checks: `make lint test` (eslint+tsc, 6 node unit tests incl. tenant filter in every query, image smoke `/ 200`); e2e on the local mart: demo pages equal PG (sales 17.671, AR 110.016/28, AP 1.245/6, P&L 106.148 − 1.245 = 104.903); seeded tenant `other` (×1000) never shown, `?tenant=other` ignored; Playwright screenshots light/dark + hover checked.
- 2026-12-08 ETL core (`apps/etl/src/etl`): keyset cursor + overlap watermark per (tenant, job) in `etl_watermark`, runner (one failing job does not stop others, every job → `etl_job_run`), read-only PgSource, ClickHouse mart adapter, tenants from `ETL_TENANTS` + `ETL_<SLUG>_DSN`, loop every `ETL_INTERVAL_SECONDS` (0 = once). 9 Odoo 20 jobs: companies, partners, products, gl_accounts, sales_lines(+by_order), invoices, gl_lines(+by_move). Checks: `make lint test` (14 passed); e2e on a throwaway Odoo 20.0 (sale_management+account demo) + ClickHouse with repo DDL, ETL run twice rc=0: FINAL counts = PG (sales 44, GL 159, accounts 184, invoices 34), revenue 17670.50, P&L 104903.46, open AR 28/110016.13 and AP 6/-1244.54 all equal to PG.
- 2026-12-08 ClickHouse DDL: `infra/clickhouse/init/01-schema.sql` (dims company/partner/product/gl_account, facts sales_line/invoice/gl_line, etl_watermark/job_run; `tenant` first key, ReplacingMergeTree(write_date, is_deleted), partition per tenant) + `02-views.sql` (v_sales_daily, v_open_invoices, v_pl_monthly); `make test` asserts them on a throwaway ClickHouse.
- 2026-12-08 repo `athera-digital/athera-insight` created (public), main + staging pushed.
- 2026-12-08 scaffold from the standard kit: web (Next.js placeholder page), etl (entrypoint + test), ClickHouse limits, CI/deploy/Dependabot.

**In progress:**
- —

**Next:**
0. Owner: test SSO from Athera ERP + demo Odoo (dashboards should show demo data).
1. Repo standard: ~~`main` protection~~ ✅, ~~environments~~ ✅ 2026-12-08; secrets `VPS_*` (owner runs the helper script), variable `APP=insight`.
2. ETL follow-ups: delete reconcile pass (`is_deleted = 1` for ids gone from the source) — check: pytest + e2e delete in local Odoo.
3. VPS: ClickHouse platform service (athera-infra), read-only Postgres roles for `athera_erp` + `demo_prod`, `make app-new APP=insight`, compose with web+etl, app.env (`INSIGHT_SESSION_SECRET`, `INSIGHT_SSO_KEY_ATHERA/DEMO`, ETL DSNs), deploy `v0.1.0`; athera-odoo `v0.2.0` with `athera_insight` installed + configured in `athera_erp` (tenant `athera`) and `demo_prod` (tenant `demo`) — check: `curl -sI https://insight.athera-digital.com` 200 and SSO from both Odoo DBs.

**Blockers / questions:**
- —

## History (last 3 sessions)
