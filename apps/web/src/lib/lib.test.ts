// Unit tests for the pure lib modules: `node --test` (Node 24 strips the types). Run by `make test`.
import assert from "node:assert/strict";
import { test } from "node:test";
import { parseFilters, rangeDates, today } from "./filters.ts";
import { QUERIES } from "./queries.ts";
import { fillDays, runningBalance, topN } from "./series.ts";

test("every catalog query is scoped by the session tenant", () => {
  for (const [name, sql] of Object.entries(QUERIES)) {
    assert.match(sql, /\btenant = \{tenant:String\}/, name);
    if (sql.includes("company_id")) assert.match(sql, /has\(\{cids:Array\(UInt32\)\}, company_id\)/, name);
  }
});

test("today is the Jakarta date", () => {
  assert.equal(today(new Date("2026-12-07T18:30:00Z")), "2026-12-08");
});

test("range presets", () => {
  assert.deepEqual(rangeDates("30d", "2026-12-08"), { from: "2026-11-09", to: "2026-12-08" });
  assert.deepEqual(rangeDates("mtd", "2026-12-08"), { from: "2026-12-01", to: "2026-12-08" });
  assert.deepEqual(rangeDates("ytd", "2026-12-08"), { from: "2026-01-01", to: "2026-12-08" });
  assert.deepEqual(rangeDates("12m", "2026-12-08"), { from: "2026-01-01", to: "2026-12-08" });
  assert.deepEqual(rangeDates("12m", "2026-03-15"), { from: "2025-04-01", to: "2026-03-15" });
});

test("filters ignore invalid input and never carry a tenant", () => {
  const now = new Date("2026-12-08T03:00:00Z");
  const f = parseFilters({ range: "bogus", company: "-1", side: "x", tenant: "other" }, "90d", now);
  assert.deepEqual(f, { range: "90d", from: "2026-09-10", to: "2026-12-08", company: 0, side: "receivable" });
  assert.equal(parseFilters({ company: "3", side: "payable" }, "all", now).company, 3);
  assert.equal(parseFilters({ company: "1.5" }, "all", now).company, 0);
});

test("fillDays fills gaps with zero", () => {
  assert.deepEqual(fillDays([["2026-12-01", 5], ["2026-12-03", 7]]), [
    ["2026-12-01", 5],
    ["2026-12-02", 0],
    ["2026-12-03", 7],
  ]);
  assert.deepEqual(fillDays([]), []);
});

test("topN folds the tail into Lainnya", () => {
  const rows: [string, number][] = [["a", 5], ["b", 4], ["c", 3], ["d", 2]];
  assert.deepEqual(topN(rows, 3), [["a", 5], ["b", 4], ["Lainnya", 5]]);
  assert.deepEqual(topN(rows, 4), rows);
});

test("runningBalance carries the balance over days", () => {
  assert.deepEqual(runningBalance(100, [["2026-12-01", 5], ["2026-12-02", 0], ["2026-12-03", -20]]), [
    ["2026-12-01", 105],
    ["2026-12-02", 105],
    ["2026-12-03", 85],
  ]);
});
