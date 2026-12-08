"""Applies the mart DDL (schema/NN-*.sql, idempotent) at ETL start, so a release brings its own schema changes."""

import re
from importlib.resources import files

_END = re.compile(r";\s*(?:\n|$)")


def statements(sql: str) -> list[str]:
    """Split a SQL file on statement-ending semicolons; drop comment-only chunks."""
    out = []
    for chunk in _END.split(sql):
        body = "\n".join(line for line in chunk.splitlines() if not line.strip().startswith("--")).strip()
        if body:
            out.append(body)
    return out


def schema_files() -> list[tuple[str, str]]:
    folder = files("etl") / "schema"
    names = sorted(p.name for p in folder.iterdir() if p.name.endswith(".sql"))
    return [(n, (folder / n).read_text(encoding="utf-8")) for n in names]


def apply(client) -> int:
    """Runs every statement in file order; returns how many ran. Connect without a default database (it may not
    exist yet: 01-schema.sql creates it)."""
    count = 0
    for _, sql in schema_files():
        for stmt in statements(sql):
            client.command(stmt)
            count += 1
    return count
