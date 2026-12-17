import { ChartCard, StatTile } from "@/components/ChartCard";
import { DataTable } from "@/components/DataTable";
import { FilterBar } from "@/components/FilterBar";
import { query } from "@/lib/clickhouse";
import { parseFilters } from "@/lib/filters";
import { fmtCompact, fmtFull, num } from "@/lib/format";
import { topN } from "@/lib/series";
import { requirePage } from "@/lib/session";

export default async function StockPage({ searchParams }: PageProps<"/stock">) {
  const session = await requirePage("/stock");
  const filters = parseFilters(await searchParams, "all");
  const [companies, [summary], byCategory, slow] = await Promise.all([
    query<{ company_id: number; name: string }>("companies", session),
    query<{ stock_value: number; products: string; slow_products: string; slow_value: number }>("stockSummary", session, filters),
    query<{ category: string; value: number }>("stockByCategory", session, filters),
    query<{
      default_code: string;
      product_name: string;
      category: string;
      qty: number;
      stock_value: number;
      last_out_day: string | null;
    }>("stockSlow", session, filters),
  ]);
  const value = num(summary?.stock_value);
  const slowValue = num(summary?.slow_value);
  const categories = topN(byCategory.map((r) => [r.category || "Tanpa kategori", num(r.value)]), 8);

  return (
    <>
      <FilterBar filters={filters} companies={companies} controls={[]} />
      <div className="tiles">
        <StatTile label="Nilai stok" value={fmtCompact(value)} note={`Rp ${fmtFull(value)}`} />
        <StatTile label="Produk ada stok" value={fmtFull(num(summary?.products))} />
        <StatTile label="Lambat bergerak" value={fmtFull(num(summary?.slow_products))} note="tidak keluar 90 hari" />
        <StatTile label="Nilai lambat bergerak" value={fmtCompact(slowValue)} note={`Rp ${fmtFull(slowValue)}`} />
      </div>
      <ChartCard
        title="Nilai stok per kategori"
        subtitle="Stok milik sendiri saat ini, qty × harga pokok (cost) produk"
        spec={categories.length ? { kind: "barH", categories: categories.map((c) => c[0]), values: categories.map((c) => c[1]) } : null}
        table={
          <DataTable
            columns={[
              { key: "category", label: "Kategori" },
              { key: "value", label: "Nilai", kind: "number" },
            ]}
            rows={categories.map(([category, value]) => ({ category, value }))}
          />
        }
      />
      <section className="card">
        <h2>Lambat bergerak</h2>
        <p className="muted">Ada stok, tetapi tidak ada barang keluar (ke pelanggan, produksi, atau penyesuaian) dalam 90 hari terakhir.</p>
        <DataTable
          columns={[
            { key: "default_code", label: "Kode" },
            { key: "product_name", label: "Produk" },
            { key: "category", label: "Kategori" },
            { key: "qty", label: "Qty", kind: "number" },
            { key: "stock_value", label: "Nilai", kind: "number" },
            { key: "last_out_day", label: "Terakhir keluar", kind: "date" },
          ]}
          rows={slow.map((r) => ({ ...r, qty: num(r.qty), stock_value: num(r.stock_value) }))}
        />
      </section>
    </>
  );
}
