"""Watermark and keyset cursor logic (pure, no I/O).

- The watermark per (tenant, job) is the cursor (write_date, id) of the last row written to ClickHouse.
- A run starts at `watermark.ts - overlap` to catch late commits: Odoo sets write_date when the transaction
  starts, so a long transaction can commit rows older than the watermark. Rows read twice do not duplicate data
  because the targets are ReplacingMergeTree.
- Pages inside a run use the keyset (_cursor_ts, _cursor_id), so thousands of rows with the same write_date
  cannot loop forever.
"""

from dataclasses import dataclass
from datetime import UTC, datetime, timedelta

EPOCH = datetime(1970, 1, 1, tzinfo=UTC)


def to_utc(value: datetime) -> datetime:
    """Naive = UTC (Odoo stores timestamps without zone, in UTC); aware values are converted."""
    if value.tzinfo is None:
        return value.replace(tzinfo=UTC)
    return value.astimezone(UTC)


@dataclass(frozen=True)
class Cursor:
    ts: datetime
    id: int


def start_cursor(watermark: Cursor | None, overlap: timedelta) -> Cursor:
    if watermark is None:
        return Cursor(EPOCH, 0)
    return Cursor(max(EPOCH, watermark.ts - overlap), 0)


def cursor_after(rows: list[dict[str, object]]) -> Cursor:
    """Cursor of a page's last row (job SQL must ORDER BY _cursor_ts, _cursor_id)."""
    last = rows[-1]
    ts = last["_cursor_ts"]
    if not isinstance(ts, datetime):
        raise TypeError("_cursor_ts must be a datetime")
    return Cursor(to_utc(ts), int(last["_cursor_id"]))


def advance(watermark: Cursor | None, page_end: Cursor) -> Cursor:
    """The watermark never moves back (a run that re-reads the overlap window ends behind the old one)."""
    if watermark is None or (page_end.ts, page_end.id) > (watermark.ts, watermark.id):
        return page_end
    return watermark
