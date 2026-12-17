# Decisions

One line per decision. Claude reads this before asking questions and must not re-open these unless asked.
Platform-wide decisions live in `athera-infra/docs/DECISIONS.md`.

| Date | Decision | Reason |
|---|---|---|
| 2026-12-08 | Monorepo: `apps/web` (Next.js 16.5, Node 24 like the website) + `apps/etl` (Python 3.12, uv) + `infra/clickhouse` | Owner: Insight = Next.js dashboard over a ClickHouse mart loaded from Odoo and other DBs |
| 2026-12-08 | Reuse `BIma-Creative-Tech/efn-platform` (ETL core, ClickHouse DDL, dashboard components, Odoo HMAC SSO) but not its ESB/F&B-specific parts | Owner: faster than starting from scratch; F&B pages there read a non-Odoo POS source |
| 2026-12-08 | One shared platform for all tenants; tenant column in every mart table + row policies (efn uses company ids, we add `tenant`) | Owner: internal Odoo, client Odoo and non-Odoo client databases |
| 2026-12-08 | ClickHouse 26.8 LTS, capped: 1.5 GiB server memory, `max_threads` 2, 512 MiB per query, 2 background merges | Owner: ClickHouse with limited threads (shared 15 GiB VPS) |
| 2026-12-08 | Two images, one deploy: `athera-insight` (web, port 3000) and `athera-insight-etl`; both run in app slot `insight` | App-slot contract is one web container; the ETL is a worker beside it |
| 2026-12-08 | Make targets run in containers (as the website repo); no Node/uv on the host | VPS has no Node toolchain; same pattern as `athera-digital-website` |
| 2026-12-08 | MVP sources: Athera ERP (`athera_erp`) + `demo_prod`; data: sales, invoices/receivables, GL P&L | Owner Q3 (stock/POS modules are not installed yet) |
| 2026-12-08 | Mart keys: ORDER BY only immutable ids `(tenant, company_id, id)`, PARTITION BY tenant, `ReplacingMergeTree(write_date, is_deleted)`; dashboards read `v_*` views with FINAL | Dedup must survive edited dates and overlap-window reloads; dropping a tenant = drop partition. Differs from efn (date in key, monthly partitions) |
| 2026-12-08 | DDL is idempotent SQL in `infra/clickhouse/init/`; tested in CI by applying it twice on a throwaway ClickHouse with the prod limits | Catches broken DDL/views before deploy |
| 2026-12-08 | `main` protected: required check `ci`, no force-push/deletion, no required review (solo owner) | Owner OK in chat |
| 2026-12-08 | ETL tenants via env: `ETL_TENANTS=<slug,…>` + `ETL_<SLUG>_DSN` (+ optional `_NAME`); all sources Odoo until a non-Odoo client exists | Fits app-slot `app.env`; no config file to mount |
| 2026-12-08 | Facts with header state (sales, GL) use two jobs: line write_date and header write_date cursors, both writing `write_date` = GREATEST(line, header) | Confirm/post writes the header only; same pattern as efn |
| 2026-12-08 | `dim_gl_account.code` = the code of the lowest company id in Odoo `code_store` | Odoo 18+ has per-company codes; mart keeps one row per account |
| 2026-12-08 | Web UI copy in Bahasa Indonesia (`lang="id"`, id-ID number/date formats); code and identifiers in English | Users are Indonesian Odoo users; scaffold already set `lang="id"` |
| 2026-12-08 | Web queries ClickHouse over plain HTTP `fetch` from a named catalog (`lib/queries.ts`), no client library; tenant only from the session (`lib/session.ts`), filters from the URL | Fewer deps; one place to audit tenant scoping (unit test asserts it) |
| 2026-12-08 | Until SSO, `INSIGHT_DEV_TENANT` (local only, never on the VPS) is the only way to get a session; otherwise `/login` | Lets the dashboard be built and tested before SSO (Next 3) |
| 2026-12-08 | Web unit tests run with `node --test` (Node 24 type stripping), no test framework | Pure lib modules only; no extra dependency |
| 2026-12-08 | Session = signed cookie `insight_session` (HMAC-SHA256 with `INSIGHT_SESSION_SECRET`, httpOnly, SameSite=Lax, 8 h, Secure behind HTTPS); no server-side session store; one-use SSO jti kept in process memory (one replica) | efn ADR-041 pattern; no Redis/DB for one app |
| 2026-12-08 | Dashboard queries are scoped to the Odoo user's companies (`cids` from the token) on top of the tenant | Multi-company tenants: a user must not see companies Odoo hides from them |
| 2026-12-08 | `INSIGHT_DEV_TENANT` works only when `NODE_ENV` is not production; the image ignores it | SSO is the only way in on the VPS |
| 2026-12-08 | Runtime = internal app like the website: `deploy/insight/` (compose web+etl, `install.sh`, `odoo-sso.sh`) at `/srv/athera/internal/insight`, deploy app `insight`; supersedes "app slot insight (`make app-new`)" | `athera-app` makes one service with image `<slot>` and rewrites compose on re-run; Insight needs two images and the analytics/db networks (owner OK) |
| 2026-12-08 | DDL moved to `apps/etl/src/etl/schema/` and applied by the ETL at every start (idempotent); supersedes `infra/clickhouse/init/` | A release brings its own schema; no manual migration on the VPS |
| 2026-12-08 | Separate env files: `web.env` (ClickHouse read-only user, session secret, SSO keys) and `etl.env` (ClickHouse ETL user, Postgres DSNs) | Least privilege per container |
| 2026-12-08 | Postgres role `insight_ro`: CONNECT + SELECT on the ETL tables only (res_users: id, partner_id), `default_transaction_read_only` | Never read password hashes or write to a source |
| 2026-12-08 | First Insight users: `admin` in each Odoo DB; others are added to *Athera Insight User* in Odoo by its admin | Owner default |
| 2026-12-08 | A job whose source table does not exist (Odoo app not installed) is recorded as `skipped` with a one-line INFO log, not `error` with a traceback | New tenants rarely have every app installed; keeps logs readable (owner OK) |
| 2026-12-08 | Demo data for tenant `demo`: `deploy/insight/demo-seed.sh` installs Sales + Invoicing in `demo_prod` and creates sample orders/invoices over the last 6 months (marker parameter, runs once) | Owner chose option a: show the dashboards with data |
| 2026-12-09 | Rebrand to "ATHERA Insight" with the new Athera logo (assets copied from athera-digital-website `public/brand/` + `src/app/` icons; image now ships `public/`) and claymorphism | Owner: Athera-wide revamp (website DECISIONS 2026-12-08), look more premium/modern |
| 2026-12-09 | Theme = light clay + auto dark (`prefers-color-scheme`) in plain CSS tokens/classes (no Tailwind/UI library); chart pair = brand violet + teal (`#6a3df0`/`#0a9b8a` light, `#9670fb`/`#14b39c` dark), all dataviz validator checks pass | Owner picked "campuran" (insight light) + "full warna brand"; teal instead of cyan because cyan fails 3:1 on white |
| 2026-12-12 | Delete reconcile = full id comparison (source vs mart live ids) every ETL pass, tombstone by INSERT … SELECT from FINAL with `is_deleted = 1`, `write_date + 1 µs`; skipped when the source table is empty but the mart is not | Simple and exact at current sizes (largest table ~2.3k rows); guard prevents wiping a tenant after a wrong/restored DSN |
| 2026-12-18 | Phase 4 (erp-product) dashboards per division live in Insight, built on tenant `demo` until a real pilot client exists; order Finance → Operation → Procurement → HR; access per role from Odoo groups via an SSO `roles` claim (plan `docs/PHASE4.md`) | Owner "ok default"; DECISIONS F T8 (dashboards read the Insight mart) |
