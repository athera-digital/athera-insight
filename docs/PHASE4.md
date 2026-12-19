# Phase 4 — Pilot: dashboards per division

Source: athera-infra `docs/DECISIONS.md` F (Phases: "4 Pilot — first client live, dashboards per division"; T2, T8) and the
Phase 4 choices of 2026-12-18 (owner "ok default"). Exit criterion: first client live within 1 month, BAST signed
(owner). This plan covers the part Claude can build before a real client exists: the dashboards.

## Choices (2026-12-18, owner "ok default")
- No real pilot client yet: build on tenant `demo` (`demo_prod`: PT Demo Athera, Kedai, Toko, Gudang, Laundry Demo
  Athera); the first real client gets the same pages.
- Order: Finance & Accounting → Operation (per vertical) → Procurement → HR (last: payroll is Release 2).
- Access per role from the user's Odoo groups, carried in the SSO token; a user only sees the pages of their roles.
- AI text for onboarding documents is not a blocker (owner adds `ANTHROPIC_API_KEY` to the onboarding `app.env` later).

## Audit (2026-12-18, `main` 07f1dcb)
| Area | Today | Gap |
|---|---|---|
| ETL jobs | companies, partners, products, gl_accounts, sales_lines, invoices, gl_lines (+ delete reconcile) | no POS, stock, purchase, HR; no tax per line; no vertical data (fnb, 3pl, laundry) |
| Mart views | `v_sales_daily`, `v_open_invoices`, `v_pl_monthly` | no cash/bank, tax, stock, purchase, POS views |
| Pages | `/sales`, `/receivables`, `/pnl` | no division grouping, no role check |
| SSO token `ait1` | tenant, sub, name, cids | no roles → every user sees every page |
| Grants | `install.sh` grants `insight_ro` SELECT per table at install time | new source tables need `install.sh` re-run by the owner (sudo) |

Odoo sources stay CE 20 + Athera modules (T4); a job whose source table does not exist in a tenant DB is skipped,
not failed (a tenant without POS has no `pos_order`).

## Steps (one PR each, each with its check)
| Step | Output | Check |
|---|---|---|
| 4.1 ✅ | This plan | PR merged |
| 4.2 ✅ | Roles in SSO: `athera_insight` (odoo-shared) adds claim `roles` (`finance`, `sales`, `inventory`, `purchase`, `hr`, `admin`) mapped from Odoo 20 CE groups (xml ids checked in the Odoo 20 source when built); Insight web checks it per page, nav shows allowed pages only; token without `roles` = all pages until odoo-shared is deployed everywhere, then refused | shared test vector with `roles` passes on both sides; odoo-shared `make test`; web test: user with `sales` only → `/pnl` 403/redirect |
| 4.3 ✅ | Finance & Accounting page group: cash/bank balance + movement (GL `asset_cash`), AR/AP aging (exists, moved under Keuangan), P&L (exists), tax recap PPN keluaran/masukan + PPh Final per month (GL lines on tax accounts, tax tag from `account_move_line.tax_line_id`) | `make test` view assertions on the ClickHouse fixture; e2e on throwaway Odoo with `athera_l10n_id_*`: figures = Odoo reports (neraca kas, laba rugi, PPh Final recap) |
| 4.4a ✅ | Operation: POS jobs (`pos_order`, `pos_order_line`, `pos_payment` method) + stock (`stock_quant` valuation, `stock_move` done) → pages Penjualan POS (per hour/day, payment method incl. QRIS) and Stok (value, slow movers) | ETL e2e: mart FINAL = Postgres counts/sums; demo scripts' companies show non-zero figures |
| 4.4b ✅ | (one PR per vertical: fnb ✅, retail ✅, 3pl ✅, laundry ✅) Operation per vertical, only for tenants with the module: food cost (`athera_fnb`), PPN digunggung recap (`athera_retail`), 3PL billing per owner (`athera_3pl`), laundry tickets per stage / overdue / unclaimed (`athera_laundry`) | figures = the module's own report on the same demo company |
| 4.5 ✅ | Procurement: `purchase_order_line` job → open PO, spend per vendor/month, late receipts | mart = Postgres; page smoke |
| 4.6 ✅ | HR: `hr_employee` (no names in the mart: counts per department/job only) → headcount, joiners/leavers | mart = Postgres; no personal data columns in DDL |
| 4.7 ✅ | Release: odoo-shared + erp with roles, Insight `v0.2.0`, owner re-runs `install.sh` for the new grants; check on `demo` tenant | `curl -4` 200, SSO from `demo_prod` per role user, every page shows data, Playwright light/dark shots |

Data minimisation: the mart holds no employee names, no customer contact data beyond what exists today.
