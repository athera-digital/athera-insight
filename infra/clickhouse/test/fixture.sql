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
