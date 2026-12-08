"""Settings from the environment.

Tenants: `ETL_TENANTS=athera,demo`; per tenant `ETL_<SLUG>_DSN` (libpq URL of a read-only Odoo role) and optional
`ETL_<SLUG>_NAME`. All sources are Odoo for now.
"""

import os
import re
from collections.abc import Mapping
from dataclasses import dataclass
from datetime import timedelta

_SLUG = re.compile(r"^[a-z][a-z0-9]{1,29}$")


@dataclass(frozen=True)
class Tenant:
    slug: str
    name: str
    dsn: str


@dataclass(frozen=True)
class Settings:
    tenants: tuple[Tenant, ...]
    ch_host: str
    ch_port: int
    ch_user: str
    ch_password: str
    ch_database: str
    interval_seconds: int
    overlap: timedelta
    batch_size: int
    max_pages: int
    statement_timeout_ms: int


def load(env: Mapping[str, str] = os.environ) -> Settings:
    tenants = []
    for slug in filter(None, (s.strip() for s in env.get("ETL_TENANTS", "").split(","))):
        if not _SLUG.match(slug):
            raise ValueError(f"invalid tenant slug {slug!r}")
        dsn = env.get(f"ETL_{slug.upper()}_DSN", "")
        if not dsn:
            raise ValueError(f"ETL_{slug.upper()}_DSN is not set")
        tenants.append(Tenant(slug, env.get(f"ETL_{slug.upper()}_NAME", slug), dsn))
    return Settings(
        tenants=tuple(tenants),
        ch_host=env.get("CLICKHOUSE_HOST", "clickhouse"),
        ch_port=int(env.get("CLICKHOUSE_PORT", "8123")),
        ch_user=env.get("CLICKHOUSE_USER", "default"),
        ch_password=env.get("CLICKHOUSE_PASSWORD", ""),
        ch_database=env.get("CLICKHOUSE_DB", "insight"),
        interval_seconds=int(env.get("ETL_INTERVAL_SECONDS", "900")),
        overlap=timedelta(seconds=int(env.get("ETL_OVERLAP_SECONDS", "300"))),
        batch_size=int(env.get("ETL_BATCH_SIZE", "5000")),
        max_pages=int(env.get("ETL_MAX_PAGES", "200")),
        statement_timeout_ms=int(env.get("ETL_STATEMENT_TIMEOUT_MS", "60000")),
    )
