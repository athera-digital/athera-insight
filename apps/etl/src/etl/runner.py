"""Incremental, paged job execution per tenant. I/O is injected so the logic is testable without databases."""

import logging
import time
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import timedelta
from typing import Any, Protocol

from etl.cursor import Cursor, advance, cursor_after, start_cursor
from etl.jobs import Job, Reconcile

log = logging.getLogger(__name__)


class SourceTableMissing(Exception):
    """The source lacks a table or column the job reads (the Odoo app or Athera module is not installed): the job is
    skipped, not failed."""


class Source(Protocol):
    def fetch(self, sql: str, cursor: Cursor, limit: int) -> list[dict[str, Any]]: ...

    def ids(self, sql: str) -> set[int]: ...


class Mart(Protocol):
    def insert(self, table: str, columns: Sequence[str], rows: list[list[Any]]) -> None: ...

    def get_watermark(self, tenant: str, job: str) -> Cursor | None: ...

    def set_watermark(self, tenant: str, job: str, cursor: Cursor) -> None: ...

    def record_run(self, tenant: str, job: str, status: str, rows: int, duration_ms: int, error: str) -> None: ...

    def live_ids(self, tenant: str, table: str, key: str) -> set[int]: ...

    def tombstone(self, tenant: str, table: str, key: str, ids: Sequence[int]) -> None: ...


@dataclass(frozen=True)
class JobResult:
    job: str
    rows: int
    pages: int
    error: str = ""


def run_job(
    tenant: str, job: Job, source: Source, mart: Mart, overlap: timedelta, batch_size: int, max_pages: int
) -> JobResult:
    watermark = mart.get_watermark(tenant, job.name)
    cursor = start_cursor(watermark, overlap)
    total = pages = 0
    while pages < max_pages:
        rows = source.fetch(job.sql, cursor, batch_size)
        if not rows:
            break
        mart.insert(job.table, ("tenant", *job.columns), [[tenant, *job.transform(r)] for r in rows])
        # Watermark only after a successful insert: a crash re-reads the page (idempotent).
        cursor = cursor_after(rows)
        watermark = advance(watermark, cursor)
        mart.set_watermark(tenant, job.name, watermark)
        total += len(rows)
        pages += 1
        if len(rows) < batch_size:
            break
    else:
        log.warning("tenant=%s job=%s hit %d pages; the rest follows next run", tenant, job.name, max_pages)
    return JobResult(job.name, total, pages)


def run_tenant(
    tenant: str,
    jobs: Sequence[Job],
    source: Source,
    mart: Mart,
    overlap: timedelta,
    batch_size: int,
    max_pages: int,
) -> list[JobResult]:
    """All jobs of one tenant. One failing job does not stop the others; every job is logged to etl_job_run
    (ok | error | skipped)."""
    results = []
    for job in jobs:
        started = time.monotonic()
        status = "ok"
        try:
            result = run_job(tenant, job, source, mart, overlap, batch_size, max_pages)
        except SourceTableMissing as exc:
            status, result = "skipped", JobResult(job.name, 0, 0, str(exc)[:1000])
        except Exception as exc:
            log.exception("tenant=%s job=%s failed", tenant, job.name)
            result = JobResult(job.name, 0, 0, f"{type(exc).__name__}: {exc}"[:1000])
        ms = int((time.monotonic() - started) * 1000)
        if result.error and status == "ok":
            status = "error"
        mart.record_run(tenant, job.name, status, result.rows, ms, result.error)
        if status == "skipped":
            log.info("tenant=%s job=%s skipped: %s", tenant, job.name, result.error)
        else:
            log.info("tenant=%s job=%s rows=%d pages=%d ms=%d", tenant, job.name, result.rows, result.pages, ms)
        results.append(result)
    return results


def reconcile_tenant(tenant: str, reconciles: Sequence[Reconcile], source: Source, mart: Mart) -> list[JobResult]:
    """Delete pass after the loads: mart rows whose id is gone from the source get a tombstone. An empty source
    table next to a non-empty mart is skipped (wrong or restored database), never a mass delete."""
    results = []
    for rc in reconciles:
        started = time.monotonic()
        status, rows, error = "ok", 0, ""
        try:
            live = mart.live_ids(tenant, rc.table, rc.key)
            present = source.ids(rc.sql)
            if live and not present:
                status, error = "skipped", f"source has no rows but the mart has {len(live)}; not deleting"
            else:
                gone = sorted(live - present)
                mart.tombstone(tenant, rc.table, rc.key, gone)
                rows = len(gone)
        except SourceTableMissing as exc:
            status, error = "skipped", str(exc)[:1000]
        except Exception as exc:
            log.exception("tenant=%s job=%s failed", tenant, rc.name)
            status, error = "error", f"{type(exc).__name__}: {exc}"[:1000]
        ms = int((time.monotonic() - started) * 1000)
        mart.record_run(tenant, rc.name, status, rows, ms, error)
        if status == "ok":
            log.info("tenant=%s job=%s deleted=%d ms=%d", tenant, rc.name, rows, ms)
        elif status == "skipped":
            log.info("tenant=%s job=%s skipped: %s", tenant, rc.name, error)
        results.append(JobResult(rc.name, rows, 0, "" if status == "skipped" else error))
    return results
