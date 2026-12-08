"""Athera Insight ETL: loads every configured tenant into the ClickHouse mart, then sleeps `interval_seconds`
(0 = run once and exit)."""

import logging
import time

import clickhouse_connect

from etl import config
from etl.adapters import ClickHouseMart, PgSource
from etl.jobs import ODOO_JOBS
from etl.runner import run_tenant

log = logging.getLogger("etl")


def run_once(settings: config.Settings, mart: ClickHouseMart) -> int:
    """One pass over all tenants; returns the number of failed jobs."""
    failed = 0
    for tenant in settings.tenants:
        mart.upsert_tenant(tenant.slug, tenant.name, "odoo")
        source = PgSource(tenant.dsn, settings.statement_timeout_ms)
        results = run_tenant(
            tenant.slug, ODOO_JOBS, source, mart, settings.overlap, settings.batch_size, settings.max_pages
        )
        failed += sum(1 for r in results if r.error)
    return failed


def main() -> None:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s %(message)s")
    settings = config.load()
    if not settings.tenants:
        log.warning("no tenants configured (ETL_TENANTS is empty)")
        return
    client = clickhouse_connect.get_client(
        host=settings.ch_host,
        port=settings.ch_port,
        username=settings.ch_user,
        password=settings.ch_password,
        database=settings.ch_database,
        connect_timeout=10,
        send_receive_timeout=300,
    )
    mart = ClickHouseMart(client)
    while True:
        failed = run_once(settings, mart)
        if settings.interval_seconds <= 0:
            raise SystemExit(1 if failed else 0)
        time.sleep(settings.interval_seconds)
