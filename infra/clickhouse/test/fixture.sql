-- Two tenants; t1 has an order line loaded twice (overlap window), a deleted line, an open and a paid invoice.
INSERT INTO insight.dim_product (tenant, product_id, template_id, default_code, name, category, product_type, active, write_date) VALUES
    ('t1', 1, 1, 'HOST', 'Hosting', 'Services', 'service', 1, '2026-01-01 00:00:00');
INSERT INTO insight.dim_partner (tenant, partner_id, name, is_company, city, country, write_date) VALUES
    ('t1', 7, 'PT Contoh', 1, 'Jakarta', 'ID', '2026-01-01 00:00:00');
INSERT INTO insight.fact_sales_line (tenant, company_id, line_id, order_id, order_ref, order_date, state, partner_id, salesperson, product_id, qty, qty_invoiced, price_unit, discount_pct, subtotal, tax_amount, total, currency, write_date) VALUES
    ('t1', 1, 10, 100, 'S00001', '2026-03-02 10:00:00', 'sale', 7, 'Ana', 1, 1, 0, 1000, 0, 1000, 110, 1110, 'IDR', '2026-03-02 10:00:00'),
    ('t1', 1, 10, 100, 'S00001', '2026-03-02 10:00:00', 'sale', 7, 'Ana', 1, 2, 0, 1000, 0, 2000, 220, 2220, 'IDR', '2026-03-02 11:00:00'),
    ('t1', 1, 11, 101, 'S00002', '2026-03-02 12:00:00', 'draft', 7, 'Ana', 1, 5, 0, 1000, 0, 5000, 550, 5550, 'IDR', '2026-03-02 12:00:00'),
    ('t2', 1, 10, 100, 'S00001', '2026-03-02 10:00:00', 'sale', 3, 'Bo', 1, 9, 0, 10, 0, 90, 0, 90, 'IDR', '2026-03-02 10:00:00');
INSERT INTO insight.fact_sales_line (tenant, company_id, line_id, order_id, order_ref, order_date, state, partner_id, salesperson, product_id, qty, qty_invoiced, price_unit, discount_pct, subtotal, tax_amount, total, currency, write_date, is_deleted) VALUES
    ('t1', 1, 12, 102, 'S00003', '2026-03-02 13:00:00', 'sale', 7, 'Ana', 1, 1, 0, 400, 0, 400, 0, 400, 'IDR', '2026-03-02 13:00:00', 0),
    ('t1', 1, 12, 102, 'S00003', '2026-03-02 13:00:00', 'sale', 7, 'Ana', 1, 1, 0, 400, 0, 400, 0, 400, 'IDR', '2026-03-03 09:00:00', 1);
INSERT INTO insight.fact_invoice (tenant, company_id, move_id, name, move_type, state, payment_state, partner_id, invoice_date, invoice_date_due, amount_untaxed, amount_tax, amount_total, amount_residual, currency, write_date) VALUES
    ('t1', 1, 50, 'INV/2026/0001', 'out_invoice', 'posted', 'not_paid', 7, '2026-01-01', '2026-01-15', 1000, 110, 1110, 1110, 'IDR', '2026-01-01 00:00:00'),
    ('t1', 1, 51, 'INV/2026/0002', 'out_invoice', 'posted', 'paid', 7, '2026-01-01', '2026-01-15', 1000, 110, 1110, 0, 'IDR', '2026-01-01 00:00:00');
INSERT INTO insight.dim_gl_account (tenant, account_id, code, name, account_type, internal_group, active, write_date) VALUES
    ('t1', 400, '400000', 'Sales', 'income', 'income', 1, '2026-01-01 00:00:00'),
    ('t1', 600, '600000', 'Hosting cost', 'expense_direct_cost', 'expense', 1, '2026-01-01 00:00:00'),
    ('t1', 120, '120000', 'Receivable', 'asset_receivable', 'asset', 1, '2026-01-01 00:00:00');
INSERT INTO insight.fact_gl_line (tenant, company_id, line_id, move_id, move_name, move_type, parent_state, journal_id, account_id, partner_id, date, debit, credit, balance, write_date) VALUES
    ('t1', 1, 1, 50, 'INV/2026/0001', 'out_invoice', 'posted', 1, 400, 7, '2026-01-01', 0, 1000, -1000, '2026-01-01 00:00:00'),
    ('t1', 1, 2, 50, 'INV/2026/0001', 'out_invoice', 'posted', 1, 120, 7, '2026-01-01', 1110, 0, 1110, '2026-01-01 00:00:00'),
    ('t1', 1, 3, 60, 'BILL/2026/0001', 'in_invoice', 'posted', 2, 600, NULL, '2026-01-05', 300, 0, 300, '2026-01-05 00:00:00'),
    ('t1', 1, 4, 61, 'BILL/2026/0002', 'in_invoice', 'draft', 2, 600, NULL, '2026-01-06', 999, 0, 999, '2026-01-06 00:00:00');
-- Finance (03-finance.sql): bank account 101, PPN keluaran tax 1 + refund, PPN masukan tax 2, PPh Final entry.
INSERT INTO insight.dim_gl_account (tenant, account_id, code, name, account_type, internal_group, active, write_date) VALUES
    ('t1', 101, '111200', 'Bank BCA', 'asset_cash', 'asset', 1, '2026-01-01 00:00:00'),
    ('t1', 210, '217100', 'PPN Keluaran', 'liability_current', 'liability', 1, '2026-01-01 00:00:00');
INSERT INTO insight.dim_tax (tenant, tax_id, company_id, name, type_tax_use, amount, write_date) VALUES
    ('t1', 1, 1, 'PPN 11%', 'sale', 11, '2026-01-01 00:00:00'),
    ('t1', 2, 1, 'PPN 11% (beli)', 'purchase', 11, '2026-01-01 00:00:00');
INSERT INTO insight.fact_gl_line (tenant, company_id, line_id, move_id, move_name, move_ref, move_type, parent_state, journal_id, account_id, partner_id, date, debit, credit, balance, tax_line_id, write_date) VALUES
    ('t1', 1, 20, 70, 'BNK1/2026/0001', '', 'entry', 'posted', 3, 101, 7, '2026-02-01', 1110, 0, 1110, NULL, '2026-02-01 00:00:00'),
    ('t1', 1, 21, 71, 'BNK1/2026/0002', '', 'entry', 'posted', 3, 101, NULL, '2026-02-03', 0, 300, -300, NULL, '2026-02-03 00:00:00'),
    ('t1', 1, 22, 72, 'BNK1/2026/0003', '', 'entry', 'draft', 3, 101, NULL, '2026-02-04', 999, 0, 999, NULL, '2026-02-04 00:00:00'),
    ('t1', 1, 23, 50, 'INV/2026/0001', '', 'out_invoice', 'posted', 1, 210, 7, '2026-01-01', 0, 110, -110, 1, '2026-01-01 00:00:00'),
    ('t1', 1, 24, 52, 'RINV/2026/0001', '', 'out_refund', 'posted', 1, 210, 7, '2026-01-20', 11, 0, 11, 1, '2026-01-20 00:00:00'),
    ('t1', 1, 25, 60, 'BILL/2026/0001', '', 'in_invoice', 'posted', 2, 210, NULL, '2026-01-05', 33, 0, 33, 2, '2026-01-05 00:00:00'),
    ('t1', 1, 26, 80, 'MISC/2026/0001', 'PPh Final UMKM 2026-01', 'entry', 'posted', 4, 600, NULL, '2026-01-31', 5, 0, 5, NULL, '2026-01-31 00:00:00'),
    ('t1', 1, 27, 80, 'MISC/2026/0001', 'PPh Final UMKM 2026-01', 'entry', 'posted', 4, 210, NULL, '2026-01-31', 0, 5, -5, NULL, '2026-01-31 00:00:00');
-- Operation (04-operation.sql): POS order 1 paid at 10:15 (old line version replaced), order 2 draft, refund order 3
-- posted at 19:05; QRIS + cash with change; stock: product 30 in two locations, 31 owned by a 3PL customer, 32 never
-- sold.
INSERT INTO insight.dim_product (tenant, product_id, template_id, default_code, name, category, product_type, active, write_date) VALUES
    ('t1', 30, 30, 'KOPI', 'Kopi susu', 'Minuman', 'consu', 1, '2026-01-01 00:00:00'),
    ('t1', 32, 32, 'GULA', 'Gula aren', 'Bahan', 'consu', 1, '2026-01-01 00:00:00');
INSERT INTO insight.fact_pos_line (tenant, company_id, line_id, order_id, order_ref, order_date, state, product_id, qty, subtotal, total, total_cost, write_date) VALUES
    ('t1', 1, 1, 1, 'Kedai/0001', '2026-03-01 10:15:00', 'draft', 30, 1, 1, 1, 0, '2026-03-01 03:15:00'),
    ('t1', 1, 1, 1, 'Kedai/0001', '2026-03-01 10:15:00', 'paid', 30, 4, 100, 111, 40, '2026-03-01 03:16:00'),
    ('t1', 1, 2, 1, 'Kedai/0001', '2026-03-01 10:15:00', 'paid', 32, 1, 50, 55.5, 20, '2026-03-01 03:16:00'),
    ('t1', 1, 3, 2, 'Kedai/0002', '2026-03-01 11:00:00', 'draft', 30, 9, 999, 999, 0, '2026-03-01 04:00:00'),
    ('t1', 1, 4, 3, 'Kedai/0003', '2026-03-01 19:05:00', 'done', 30, -1, -20, -22.2, -10, '2026-03-01 12:05:00');
INSERT INTO insight.fact_pos_payment (tenant, company_id, payment_id, order_id, payment_date, state, method_id, method_name, method_type, amount, write_date) VALUES
    ('t1', 1, 1, 1, '2026-03-01 10:15:00', 'paid', 2, 'QRIS (statis)', 'bank', 100, '2026-03-01 03:16:00'),
    ('t1', 1, 2, 1, '2026-03-01 10:15:00', 'paid', 1, 'Tunai', 'cash', 70, '2026-03-01 03:16:00'),
    ('t1', 1, 3, 1, '2026-03-01 10:15:00', 'paid', 1, 'Tunai', 'cash', -3.5, '2026-03-01 03:16:00'),
    ('t1', 1, 4, 2, '2026-03-01 11:00:00', 'draft', 1, 'Tunai', 'cash', 999, '2026-03-01 04:00:00');
INSERT INTO insight.fact_stock_quant (tenant, company_id, quant_id, product_id, location_id, owned, quantity, unit_cost, write_date) VALUES
    ('t1', 1, 1, 30, 5, 1, 10, 2.5, '2026-03-01 00:00:00'),
    ('t1', 1, 2, 30, 6, 1, 5, 2.5, '2026-03-01 00:00:00'),
    ('t1', 1, 3, 31, 5, 0, 100, 1, '2026-03-01 00:00:00'),
    ('t1', 1, 4, 32, 5, 1, 4, 10, '2026-03-01 00:00:00');
INSERT INTO insight.fact_stock_move (tenant, company_id, move_id, date, product_id, qty, from_usage, to_usage, write_date) VALUES
    ('t1', 1, 1, '2026-02-01 09:00:00', 30, 1, 'internal', 'customer', '2026-02-01 00:00:00'),
    ('t1', 1, 2, '2026-03-02 09:00:00', 30, 1, 'internal', 'customer', '2026-03-02 00:00:00'),
    ('t1', 1, 3, '2026-03-05 09:00:00', 30, 1, 'internal', 'internal', '2026-03-05 00:00:00'),
    ('t1', 1, 4, '2026-01-05 09:00:00', 32, 5, 'supplier', 'internal', '2026-01-05 00:00:00');

-- FnB (05-fnb.sql), own tenant so the other views' checks stay as they are: tax 21 = PBJT 10 %, tax 20 = PPN; income 601 and COGS 602; menu cost;
-- company 2 has no PBJT tax (not FnB), so its sales stay out of food cost.
INSERT INTO insight.dim_fnb_tax (tenant, tax_id, company_id, is_pbjt, write_date) VALUES
    ('t3', 20, 1, 0, '2026-01-01 00:00:00'), ('t3', 21, 1, 1, '2026-01-01 00:00:00');
INSERT INTO insight.dim_gl_account (tenant, account_id, code, name, account_type, internal_group, active, write_date) VALUES
    ('t3', 601, '4-1001', 'Penjualan makanan', 'income', 'income', 1, '2026-01-01 00:00:00'),
    ('t3', 602, '5-1001', 'HPP makanan', 'expense_direct_cost', 'expense', 1, '2026-01-01 00:00:00');
INSERT INTO insight.fact_gl_line (tenant, company_id, line_id, move_id, move_name, move_ref, move_type, parent_state, journal_id, account_id, partner_id, date, debit, credit, balance, tax_line_id, tax_ids, write_date) VALUES
    ('t3', 1, 9001, 900, 'POSS/1', '', 'entry', 'posted', 1, 601, NULL, '2026-05-10', 0, 200, -200, NULL, [20, 21], '2026-05-10 00:00:00'),
    ('t3', 1, 9002, 900, 'POSS/1', '', 'entry', 'posted', 1, 601, NULL, '2026-05-10', 0, 50, -50, NULL, [20], '2026-05-10 00:00:00'),
    ('t3', 1, 9003, 900, 'POSS/1', '', 'entry', 'posted', 1, 2, NULL, '2026-05-10', 0, 20, -20, 21, [], '2026-05-10 00:00:00'),
    ('t3', 1, 9004, 900, 'POSS/1', '', 'entry', 'posted', 1, 602, NULL, '2026-05-10', 75, 0, 75, NULL, [], '2026-05-10 00:00:00'),
    ('t3', 1, 9005, 901, 'POSS/2', '', 'entry', 'draft', 1, 601, NULL, '2026-05-11', 0, 999, -999, NULL, [21], '2026-05-11 00:00:00'),
    ('t3', 2, 9006, 902, 'INV/1', '', 'out_invoice', 'posted', 1, 601, NULL, '2026-05-12', 0, 5000, -5000, NULL, [20], '2026-05-12 00:00:00');
INSERT INTO insight.fact_fnb_menu_cost (tenant, company_id, row_id, bom_id, product_tmpl_id, product_name, price, cost, write_date) VALUES
    ('t3', 1, 1200001, 12, 30, 'Nasi goreng', 25000, 9000, '2026-01-01 00:00:00'),
    ('t3', 1, 1200001, 12, 30, 'Nasi goreng', 25000, 8000, '2026-02-01 00:00:00');

-- Retail (06-retail.sql), own tenant t4: day 1 shop 2 exempt (08) 300 → vat 36 (module keeps VAT for 07/08);
-- non-luxury goods 1000 + 1001 - 500 (refund) → base 1501,
-- other 1376 (1375.9), vat 165 (165.12); exempt goods 300; invoiced, draft and collector lines left out; day 2
-- luxury + STLG 20 % 1000 → other 1000, vat 120, stlg 200.
INSERT INTO insight.fact_retail_pos_line (tenant, company_id, line_id, order_id, order_ref, order_date, state, config_id, shop, invoiced, trx_code, good_service, non_luxury, stlg_rate, base, booked_tax, write_date) VALUES
    ('t4', 1, 1, 1, 'T/1', '2026-04-01 10:00:00', 'paid', 2, 'Kasir 1', 0, 'Normal', 'A', 1, 0, 1000, 110, '2026-04-01 00:00:00'),
    ('t4', 1, 2, 2, 'T/2', '2026-04-01 23:30:00', 'done', 2, 'Kasir 1', 0, 'Normal', 'A', 1, 0, 1001, 110.11, '2026-04-01 00:00:00'),
    ('t4', 1, 3, 3, 'T/3', '2026-04-01 12:00:00', 'paid', 2, 'Kasir 1', 0, 'Normal', 'A', 1, 0, -500, -55, '2026-04-01 00:00:00'),
    ('t4', 1, 4, 1, 'T/1', '2026-04-01 10:00:00', 'paid', 2, 'Kasir 1', 0, '08', 'A', 0, 0, 300, 0, '2026-04-01 00:00:00'),
    ('t4', 1, 5, 4, 'T/4', '2026-04-01 10:00:00', 'paid', 2, 'Kasir 1', 1, 'Normal', 'A', 1, 0, 9999, 999, '2026-04-01 00:00:00'),
    ('t4', 1, 6, 5, 'T/5', '2026-04-01 10:00:00', 'draft', 2, 'Kasir 1', 0, 'Normal', 'A', 1, 0, 9999, 999, '2026-04-01 00:00:00'),
    ('t4', 1, 7, 6, 'T/6', '2026-04-01 10:00:00', 'paid', 2, 'Kasir 1', 0, '', 'A', 0, 0, 9999, 999, '2026-04-01 00:00:00'),
    ('t4', 1, 8, 7, 'T/7', '2026-04-02 10:00:00', 'paid', 2, 'Kasir 1', 0, 'Normal', 'A', 0, 20, 1000, 120, '2026-04-02 00:00:00');
INSERT INTO insight.dim_module (tenant, module_id, name, state, write_date) VALUES
    ('t4', 1, 'athera_retail', 'installed', '2026-01-01 00:00:00'), ('t4', 2, 'athera_fnb', 'uninstalled', '2026-01-01 00:00:00');

-- 3PL (07-3pl.sql), own tenant t5: billing 1 draft then posted (newest wins: posted 1000000); billing 2 draft 500000;
-- cancelled and deleted invoices, and a deleted billing, left out. Snapshots: 2 days, owner name from dim_partner.
INSERT INTO insight.dim_partner (tenant, partner_id, name, is_company, city, country, write_date) VALUES
    ('t5', 40, 'PT Pemilik A', 1, '', 'ID', '2026-01-01 00:00:00'), ('t5', 41, 'PT Pemilik B', 1, '', 'ID', '2026-01-01 00:00:00');
INSERT INTO insight.fact_3pl_billing (tenant, company_id, billing_id, contract_id, contract_name, partner_id, date_from, date_to, invoice_name, invoice_state, amount_untaxed, write_date, is_deleted) VALUES
    ('t5', 1, 1, 1, 'KTR/A', 40, '2026-11-01', '2026-11-30', '/', 'draft', 900000, '2026-12-01 00:00:00', 0),
    ('t5', 1, 1, 1, 'KTR/A', 40, '2026-11-01', '2026-11-30', 'INV/1', 'posted', 1000000, '2026-12-02 00:00:00', 0),
    ('t5', 1, 2, 2, 'KTR/B', 41, '2026-11-10', '2026-11-30', '/', 'draft', 500000, '2026-12-01 00:00:00', 0),
    ('t5', 1, 3, 1, 'KTR/A', 40, '2026-10-01', '2026-10-31', 'INV/0', 'cancel', 999, '2026-11-01 00:00:00', 0),
    ('t5', 1, 4, 2, 'KTR/B', 41, '2026-10-01', '2026-10-31', '', '', 0, '2026-11-01 00:00:00', 0),
    ('t5', 1, 5, 2, 'KTR/B', 41, '2026-09-01', '2026-09-30', 'INV/9', 'posted', 777, '2026-11-01 00:00:00', 1);
INSERT INTO insight.fact_3pl_snapshot (tenant, company_id, snapshot_id, contract_id, partner_id, date, pallets, volume, locations, write_date) VALUES
    ('t5', 1, 1, 1, 40, '2026-11-01', 4, 1.5, 4, '2026-11-01 00:00:00'),
    ('t5', 1, 1, 1, 40, '2026-11-01', 5, 1.5, 4, '2026-11-02 00:00:00'),
    ('t5', 1, 2, 1, 40, '2026-11-02', 3, 1.2, 3, '2026-11-02 00:00:00');

-- Laundry (08-laundry.sql), own tenant t6, times relative to now(): company 1 limit 10 days, company 2 no row (14).
-- 1 washing, promised 1 h ago → late; 2 ironing, promised in 5 h; 3 ready 11 days → unclaimed (c1 limit 10);
-- 4 ready 12 days in c2 → not unclaimed (14); 5 done and 6 cancel left out; 7 received then (newer) ready 2 days.
INSERT INTO insight.dim_partner (tenant, partner_id, name, is_company, city, country, write_date) VALUES
    ('t6', 50, 'Bu Sari', 0, '', 'ID', '2026-01-01 00:00:00');
INSERT INTO insight.dim_laundry_company (tenant, company_id, unclaimed_days, write_date) VALUES ('t6', 1, 10, '2026-01-01 00:00:00');
INSERT INTO insight.fact_laundry_order (tenant, company_id, order_id, ticket, partner_id, service_level, state, date_received, date_promised, date_ready, date_done, weight_kg, item_count, write_date) VALUES
    ('t6', 1, 1, 'L/1', 50, 'Reguler', 'washing', now() - INTERVAL 3 DAY, now() - INTERVAL 1 HOUR, NULL, NULL, 3.5, 0, '2026-01-01 00:00:00'),
    ('t6', 1, 2, 'L/2', 50, 'Express', 'ironing', now() - INTERVAL 1 HOUR, now() + INTERVAL 5 HOUR, NULL, NULL, 2, 0, '2026-01-01 00:00:00'),
    ('t6', 1, 3, 'L/3', 50, 'Reguler', 'ready', now() - INTERVAL 14 DAY, now() - INTERVAL 12 DAY, now() - INTERVAL 11 DAY, NULL, 4, 0, '2026-01-01 00:00:00'),
    ('t6', 2, 4, 'L/4', 50, 'Reguler', 'ready', now() - INTERVAL 14 DAY, now() - INTERVAL 13 DAY, now() - INTERVAL 12 DAY, NULL, 0, 2, '2026-01-01 00:00:00'),
    ('t6', 1, 5, 'L/5', 50, 'Reguler', 'done', now() - INTERVAL 9 DAY, now() - INTERVAL 7 DAY, now() - INTERVAL 7 DAY, now() - INTERVAL 6 DAY, 5, 0, '2026-01-01 00:00:00'),
    ('t6', 1, 6, 'L/6', 50, 'Reguler', 'cancel', now() - INTERVAL 9 DAY, now() - INTERVAL 7 DAY, NULL, NULL, 5, 0, '2026-01-01 00:00:00'),
    ('t6', 1, 7, 'L/7', 50, 'Reguler', 'received', now() - INTERVAL 5 DAY, now() - INTERVAL 3 DAY, NULL, NULL, 1, 0, '2026-01-01 00:00:00'),
    ('t6', 1, 7, 'L/7', 50, 'Reguler', 'ready', now() - INTERVAL 5 DAY, now() - INTERVAL 3 DAY, now() - INTERVAL 2 DAY, NULL, 1, 0, '2026-01-02 00:00:00');

-- Procurement (09-purchase.sql), own tenant t7. P1 confirmed, planned 2 days ago, receipt open, 4/10 received → late,
-- open 600 of 1500; P2 newest version confirmed, planned in 5 days → not late; P3 fully received → not late;
-- P6 not received but no open receipt (all done/cancelled) → not late (Odoo rule); P4 draft, P5 cancel left out.
INSERT INTO insight.dim_partner (tenant, partner_id, name, is_company, city, country, write_date) VALUES
    ('t7', 60, 'CV Pemasok A', 1, '', 'ID', '2026-01-01 00:00:00'), ('t7', 61, 'PT Pemasok B', 1, '', 'ID', '2026-01-01 00:00:00');
INSERT INTO insight.fact_purchase_line (tenant, company_id, line_id, order_id, order_ref, partner_id, state, date_order, date_approve, order_date_planned, product_id, qty, qty_received, qty_invoiced, subtotal, subtotal_company, currency, open_receipt, write_date) VALUES
    ('t7', 1, 1, 1, 'P1', 60, 'purchase', '2026-03-01 09:00:00', '2026-03-05 09:00:00', now() - INTERVAL 2 DAY, 1, 10, 4, 0, 1000, 1000, 'IDR', 1, '2026-03-05 00:00:00'),
    ('t7', 1, 2, 1, 'P1', 60, 'purchase', '2026-03-01 09:00:00', '2026-03-05 09:00:00', now() - INTERVAL 2 DAY, 2, 5, 5, 5, 500, 500, 'IDR', 1, '2026-03-05 00:00:00'),
    ('t7', 1, 3, 2, 'P2', 61, 'draft', '2026-04-01 09:00:00', NULL, now() + INTERVAL 5 DAY, 1, 2, 0, 0, 200, 200, 'IDR', 1, '2026-04-01 00:00:00'),
    ('t7', 1, 3, 2, 'P2', 61, 'purchase', '2026-04-01 09:00:00', '2026-04-10 09:00:00', now() + INTERVAL 5 DAY, 1, 2, 0, 0, 200, 200, 'IDR', 1, '2026-04-10 00:00:00'),
    ('t7', 1, 4, 3, 'P3', 60, 'purchase', '2026-04-01 09:00:00', '2026-04-01 10:00:00', now() - INTERVAL 9 DAY, 1, 1, 1, 1, 300, 300, 'IDR', 0, '2026-04-01 00:00:00'),
    ('t7', 1, 5, 4, 'P4', 60, 'draft', '2026-04-01 09:00:00', NULL, now() - INTERVAL 9 DAY, 1, 1, 0, 0, 999, 999, 'IDR', 1, '2026-04-01 00:00:00'),
    ('t7', 1, 6, 5, 'P5', 60, 'cancel', '2026-04-01 09:00:00', '2026-04-01 10:00:00', now() - INTERVAL 9 DAY, 1, 1, 0, 0, 999, 999, 'IDR', 1, '2026-04-01 00:00:00'),
    ('t7', 1, 7, 6, 'P6', 61, 'purchase', '2026-04-01 09:00:00', '2026-04-02 10:00:00', now() - INTERVAL 9 DAY, 1, 3, 0, 0, 90, 90, 'IDR', 0, '2026-04-02 00:00:00');

-- HR (10-hr.sql), own tenant t8. E1 employed (Dapur/Koki); E2 left 2026-02-15 (archived), older version first;
-- E3 joined 2026-03-01, no department; E4 archived without departure → left out; E5 deleted → left out;
-- E6 departure in the future, still employed. Department 2 renamed (newest name wins).
INSERT INTO insight.dim_hr_department (tenant, department_id, company_id, name, write_date) VALUES
    ('t8', 1, 1, 'Dapur', '2026-01-01 00:00:00'), ('t8', 2, 1, 'Kasir', '2026-01-01 00:00:00'),
    ('t8', 2, 1, 'Kasir & Pelayan', '2026-02-01 00:00:00');
INSERT INTO insight.dim_hr_job (tenant, job_id, company_id, name, write_date) VALUES
    ('t8', 1, 1, 'Koki', '2026-01-01 00:00:00'), ('t8', 2, 1, 'Kasir', '2026-01-01 00:00:00');
INSERT INTO insight.fact_hr_employee (tenant, company_id, employee_id, department_id, job_id, active, date_joined, date_left, write_date, is_deleted) VALUES
    ('t8', 1, 1, 1, 1, 1, '2025-06-01', NULL, '2026-01-01 00:00:00', 0),
    ('t8', 1, 2, 2, 2, 1, '2025-09-01', NULL, '2026-01-01 00:00:00', 0),
    ('t8', 1, 2, 2, 2, 0, '2025-09-01', '2026-02-15', '2026-02-16 00:00:00', 0),
    ('t8', 1, 3, 0, 2, 1, '2026-03-01', NULL, '2026-03-01 00:00:00', 0),
    ('t8', 1, 4, 1, 1, 0, '2025-01-01', NULL, '2026-01-01 00:00:00', 0),
    ('t8', 1, 5, 1, 1, 1, '2025-01-01', NULL, '2026-01-01 00:00:00', 0),
    ('t8', 1, 5, 1, 1, 1, '2025-01-01', NULL, '2026-01-02 00:00:00', 1),
    ('t8', 1, 6, 2, 2, 1, '2025-01-01', '2099-01-31', '2026-01-01 00:00:00', 0);
