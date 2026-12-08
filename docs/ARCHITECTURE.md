# Architecture

## Overview
Odoo (Athera ERP, client Odoo) and non-Odoo client databases → **etl** (Python, incremental per tenant) →
**ClickHouse** mart (`tenant` on every row) → **web** (Next.js) → Traefik → `insight.athera-digital.com`.
Users come in via SSO from Odoo: the Odoo addon signs a short-lived token, web turns it into a session cookie
holding the tenant; every query filters by that tenant.

## Services
| Service | Tech | Port | Notes |
|---|---|---|---|
| web | Next.js 16 standalone | 3000 | `/srv/athera/internal/insight`, alias `athera-insight` |
| etl | Python 3.12 worker | — | reads sources read-only, writes ClickHouse |
| clickhouse | ClickHouse 26.8 LTS | 8123 (internal) | local: compose; VPS: platform service, capped memory/threads |

## Data
Mart tables (planned): `fact_sales_line`, `fact_invoice`, `fact_gl_line`, dims company/partner/product/account,
`etl_watermark`, `etl_job_run` — all keyed by `tenant`.

## Deploy
Local: `make up` · Production: tag `v*` → GHCR images `athera-insight` + `athera-insight-etl` → `athera-deploy insight <tag>`
(`deploy/insight/`: compose, one-time `install.sh`, `odoo-sso.sh` per Odoo DB). ClickHouse = athera-infra `platform/clickhouse`.
