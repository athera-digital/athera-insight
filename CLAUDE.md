# athera-insight

Athera Insight: multi-tenant analytics dashboards. An ETL loads each tenant's sources (Athera ERP, client Odoo
instances, non-Odoo client databases) into a shared ClickHouse mart; a Next.js app shows the dashboards. Users
arrive via SSO from Odoo (Athera admins from Athera ERP, client users from their own Odoo).

## Stack
- Web `apps/web`: Node 24.23 · Next.js 16.5.1 (App Router, standalone) · React 19.3.1 · TypeScript 5.9 · ESLint 10
- ETL `apps/etl`: Python 3.12 · uv 0.13.13 · psycopg 3.3.9 · clickhouse-connect 1.14.0 · ruff 0.17.6 · pytest 9.2
- Mart: ClickHouse 26.8 LTS (memory/thread caps in `infra/clickhouse/`)
- Reference implementation: `BIma-Creative-Tech/efn-platform` (`services/insight-web`, `services/etl`, `infra/clickhouse`)

## Commands (everything runs in Docker; prefix with `sg docker -c` if the shell lacks the docker group)
| Task | Command |
|---|---|
| First setup | `make setup` |
| Web dev server | `make dev` |
| Lint (eslint+tsc, ruff) | `make lint` |
| Tests (web smoke, etl pytest, DDL+views on a throwaway ClickHouse) | `make test` |
| Build images | `make build` |
| Local stack (web, etl, clickhouse) | `make up` / `make down` |

## Folder map
- `apps/web/` — Next.js dashboard (`src/app`), own Dockerfile/Makefile
- `apps/etl/` — Python ETL (`src/etl`, `tests/`), own Dockerfile/Makefile
- `infra/clickhouse/` — local limits (`config.d`, `users.d`), `test/` fixture + view assertions; DDL lives in `apps/etl/src/etl/schema/NN-*.sql` (idempotent, applied by the ETL at start)
- `docs/` — PROGRESS, DECISIONS, ARCHITECTURE

## Project-specific rules
- Every mart row carries `tenant`; every dashboard query filters by the tenant from the session (never from the URL).
- Odoo sources are read-only (dedicated read-only Postgres role); never write to a source database.
- Keep ClickHouse within its caps (shared VPS): no unbounded queries, `max_threads` stays low.
- Images: `ghcr.io/athera-digital/athera-insight` (web) and `athera-insight-etl`; base images digest-pinned.

## Environments
- Local: docker compose · Production: tag `v*` → app slot `insight` on the Athera VPS (manual approval)
