"""I/O adapters: Odoo PostgreSQL (read-only source) and the ClickHouse mart."""

from collections.abc import Sequence
from datetime import UTC, datetime
from typing import Any

import psycopg
from clickhouse_connect.driver.client import Client
from psycopg.rows import dict_row

from etl.cursor import Cursor, to_utc
from etl.runner import SourceTableMissing

_TOMBSTONE_CHUNK = 1000


class PgSource:
    """One connection per page: read-only transaction, UTC session, statement timeout."""

    def __init__(self, dsn: str, statement_timeout_ms: int) -> None:
        self._dsn = dsn
        self._options = (
            f"-c default_transaction_read_only=on -c statement_timeout={int(statement_timeout_ms)} -c TimeZone=UTC"
        )

    def fetch(self, sql: str, cursor: Cursor, limit: int) -> list[dict[str, Any]]:
        params = {"cursor_ts": cursor.ts, "cursor_id": cursor.id, "limit": limit}
        with psycopg.connect(
            self._dsn,
            autocommit=True,
            row_factory=dict_row,
            options=self._options,
            application_name="athera-insight-etl",
            connect_timeout=10,
        ) as conn:
            try:
                return conn.execute(sql, params).fetchall()
            except (psycopg.errors.UndefinedTable, psycopg.errors.UndefinedColumn) as exc:
                raise SourceTableMissing(str(exc).splitlines()[0]) from exc

    def ids(self, sql: str) -> set[int]:
        with psycopg.connect(
            self._dsn, autocommit=True, options=self._options, application_name="athera-insight-etl", connect_timeout=10
        ) as conn:
            try:
                return {int(r[0]) for r in conn.execute(sql)}
            except (psycopg.errors.UndefinedTable, psycopg.errors.UndefinedColumn) as exc:
                raise SourceTableMissing(str(exc).splitlines()[0]) from exc


class ClickHouseMart:
    def __init__(self, client: Client) -> None:
        self._client = client

    def insert(self, table: str, columns: Sequence[str], rows: list[list[Any]]) -> None:
        if rows:
            self._client.insert(table, rows, column_names=list(columns))

    def get_watermark(self, tenant: str, job: str) -> Cursor | None:
        rows = self._client.query(
            "SELECT write_date, last_id FROM etl_watermark FINAL WHERE tenant = {t:String} AND job = {j:String}",
            parameters={"t": tenant, "j": job},
        ).result_rows
        return Cursor(to_utc(rows[0][0]), int(rows[0][1])) if rows else None

    def set_watermark(self, tenant: str, job: str, cursor: Cursor) -> None:
        self._client.insert(
            "etl_watermark",
            [[tenant, job, cursor.ts, cursor.id, datetime.now(UTC)]],
            column_names=["tenant", "job", "write_date", "last_id", "updated_at"],
        )

    def record_run(self, tenant: str, job: str, status: str, rows: int, duration_ms: int, error: str) -> None:
        self._client.insert(
            "etl_job_run",
            [[tenant, job, datetime.now(UTC), status, rows, duration_ms, error]],
            column_names=["tenant", "job", "run_ts", "status", "rows", "duration_ms", "error"],
        )

    def upsert_tenant(self, tenant: str, name: str, kind: str) -> None:
        self._client.insert(
            "dim_tenant",
            [[tenant, name, kind, datetime.now(UTC)]],
            column_names=["tenant", "name", "kind", "updated_at"],
        )

    def live_ids(self, tenant: str, table: str, key: str) -> set[int]:
        rows = self._client.query(
            f"SELECT {key} FROM {table} FINAL WHERE tenant = {{t:String}} AND is_deleted = 0",
            parameters={"t": tenant},
        ).result_rows
        return {int(r[0]) for r in rows}

    def tombstone(self, tenant: str, table: str, key: str, ids: Sequence[int]) -> None:
        """Re-insert the newest version with is_deleted = 1 and write_date + 1 µs, so it wins under FINAL."""
        for i in range(0, len(ids), _TOMBSTONE_CHUNK):
            self._client.command(
                f"INSERT INTO {table} SELECT * REPLACE (1 AS is_deleted, "
                f"write_date + toIntervalMicrosecond(1) AS write_date, now() AS _loaded_at) "
                f"FROM {table} FINAL WHERE tenant = {{t:String}} AND {key} IN {{ids:Array(UInt64)}}",
                parameters={"t": tenant, "ids": list(ids[i : i + _TOMBSTONE_CHUNK])},
            )
