from datetime import UTC, datetime, timedelta

from etl.cursor import EPOCH, Cursor, advance, start_cursor
from etl.jobs import Job, Reconcile
from etl.runner import SourceTableMissing, reconcile_tenant, run_job, run_tenant

T0 = datetime(2026, 12, 1, tzinfo=UTC)


def row(i, ts):
    return {"id": i, "_cursor_ts": ts.replace(tzinfo=None), "_cursor_id": i}


class FakeSource:
    """Applies the keyset contract to an in-memory table."""

    def __init__(self, rows):
        self.rows = sorted(rows, key=lambda r: (r["_cursor_ts"], r["_cursor_id"]))
        self.calls = []

    def fetch(self, sql, cursor, limit):
        self.calls.append(cursor)
        ts = cursor.ts.replace(tzinfo=None)
        return [r for r in self.rows if (r["_cursor_ts"], r["_cursor_id"]) > (ts, cursor.id)][:limit]


class FakeMart:
    def __init__(self, fail_on=None):
        self.inserted, self.watermarks, self.runs, self.fail_on = [], {}, [], fail_on

    def insert(self, table, columns, rows):
        if table == self.fail_on:
            raise RuntimeError("boom")
        self.inserted.append((table, tuple(columns), rows))

    def get_watermark(self, tenant, job):
        return self.watermarks.get((tenant, job))

    def set_watermark(self, tenant, job, cursor):
        self.watermarks[(tenant, job)] = cursor

    def record_run(self, tenant, job, status, rows, duration_ms, error):
        self.runs.append((tenant, job, status, rows, error))


JOB = Job("j", "sql", "t", ("id",), lambda r: [r["id"]])


def test_pages_until_short_page_and_prepends_tenant():
    src = FakeSource([row(i, T0) for i in range(1, 6)])  # 5 rows with the same timestamp
    mart = FakeMart()
    res = run_job("acme", JOB, src, mart, timedelta(minutes=5), batch_size=2, max_pages=10)
    assert (res.rows, res.pages) == (5, 3)
    assert [r for _, _, rows in mart.inserted for r in rows] == [["acme", i] for i in range(1, 6)]
    assert mart.inserted[0][1] == ("tenant", "id")
    assert mart.watermarks[("acme", "j")] == Cursor(T0, 5)


def test_next_run_restarts_at_watermark_minus_overlap():
    mart = FakeMart()
    mart.watermarks[("acme", "j")] = Cursor(T0, 9)
    src = FakeSource([row(9, T0)])
    run_job("acme", JOB, src, mart, timedelta(minutes=5), batch_size=10, max_pages=10)
    assert src.calls[0] == Cursor(T0 - timedelta(minutes=5), 0)
    assert mart.watermarks[("acme", "j")] == Cursor(T0, 9)  # re-read row, watermark unchanged


def test_max_pages_stops_and_keeps_progress():
    src = FakeSource([row(i, T0 + timedelta(seconds=i)) for i in range(1, 10)])
    mart = FakeMart()
    res = run_job("acme", JOB, src, mart, timedelta(0), batch_size=2, max_pages=2)
    assert res.rows == 4
    assert mart.watermarks[("acme", "j")].id == 4


def test_failed_job_is_recorded_and_others_run():
    mart = FakeMart(fail_on="bad")
    jobs = [Job("a", "", "bad", ("id",), lambda r: [r["id"]]), JOB]
    results = run_tenant("acme", jobs, FakeSource([row(1, T0)]), mart, timedelta(0), 10, 10)
    assert [r.error for r in results] == ["RuntimeError: boom", ""]
    assert [(j, s) for _, j, s, _, _ in mart.runs] == [("a", "error"), ("j", "ok")]
    assert ("acme", "a") not in mart.watermarks


def test_cursor_helpers():
    assert start_cursor(None, timedelta(minutes=5)) == Cursor(EPOCH, 0)
    assert start_cursor(Cursor(EPOCH, 3), timedelta(minutes=5)) == Cursor(EPOCH, 0)
    assert advance(Cursor(T0, 5), Cursor(T0, 2)) == Cursor(T0, 5)


def test_missing_source_table_is_skipped_not_failed():
    class NoTable:
        def fetch(self, sql, cursor, limit):
            raise SourceTableMissing('relation "sale_order_line" does not exist')

    mart = FakeMart()
    results = run_tenant("acme", [JOB], NoTable(), mart, timedelta(0), 10, 10)
    assert results[0].error == 'relation "sale_order_line" does not exist'
    assert [(j, s) for _, j, s, _, _ in mart.runs] == [("j", "skipped")]
    assert mart.watermarks == {}


class ReconcileMart(FakeMart):
    def __init__(self, live):
        super().__init__()
        self.live, self.tombstoned = live, []

    def live_ids(self, tenant, table, key):
        return set(self.live)

    def tombstone(self, tenant, table, key, ids):
        self.tombstoned.append((tenant, table, key, list(ids)))


class IdSource:
    def __init__(self, ids):
        self._ids = ids

    def ids(self, sql):
        if isinstance(self._ids, Exception):
            raise self._ids
        return set(self._ids)


RC = Reconcile("t_deletes", "SELECT id FROM t", "t", "t_id")


def test_reconcile_tombstones_ids_gone_from_source():
    mart = ReconcileMart({1, 2, 3, 4})
    results = reconcile_tenant("acme", [RC], IdSource({1, 3, 5}), mart)
    assert mart.tombstoned == [("acme", "t", "t_id", [2, 4])]
    assert (results[0].rows, results[0].error) == (2, "")
    assert mart.runs == [("acme", "t_deletes", "ok", 2, "")]


def test_reconcile_never_mass_deletes_from_an_empty_source():
    mart = ReconcileMart({1, 2})
    results = reconcile_tenant("acme", [RC], IdSource(set()), mart)
    assert mart.tombstoned == []
    assert results[0].error == ""
    assert mart.runs[0][2] == "skipped"


def test_reconcile_missing_table_skipped_and_error_recorded():
    mart = ReconcileMart({1})
    reconcile_tenant("acme", [RC], IdSource(SourceTableMissing("no table")), mart)
    results = reconcile_tenant("acme", [RC], IdSource(RuntimeError("boom")), mart)
    assert [r[2] for r in mart.runs] == ["skipped", "error"]
    assert results[0].error == "RuntimeError: boom"
    assert mart.tombstoned == []
