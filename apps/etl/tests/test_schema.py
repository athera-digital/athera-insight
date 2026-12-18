from etl.schema import schema_files, statements


def test_statements_split_and_drop_comments():
    sql = "-- head; note\nCREATE TABLE a (x UInt8);\n\n-- only a comment\nCREATE VIEW v AS\nSELECT 1;"
    assert statements(sql) == ["CREATE TABLE a (x UInt8)", "CREATE VIEW v AS\nSELECT 1"]


def test_packaged_schema_is_ordered_and_idempotent():
    files = schema_files()
    assert [n for n, _ in files] == [
        "01-schema.sql",
        "02-views.sql",
        "03-finance.sql",
        "04-operation.sql",
        "05-fnb.sql",
        "06-retail.sql",
        "07-3pl.sql",
        "08-laundry.sql",
        "09-purchase.sql",
    ]
    stmts = [s for _, sql in files for s in statements(sql)]
    assert stmts[0] == "CREATE DATABASE IF NOT EXISTS insight"
    idempotent = (
        "CREATE DATABASE IF NOT EXISTS",
        "CREATE TABLE IF NOT EXISTS",
        "CREATE OR REPLACE VIEW",
        "ALTER TABLE insight.fact_gl_line ADD COLUMN IF NOT EXISTS",
    )
    for s in stmts:
        assert s.startswith(idempotent), s
