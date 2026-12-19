import { ChartCard, StatTile } from "@/components/ChartCard";
import { DataTable } from "@/components/DataTable";
import { FilterBar } from "@/components/FilterBar";
import { query } from "@/lib/clickhouse";
import { parseFilters } from "@/lib/filters";
import { fmtCompact, fmtFull, num } from "@/lib/format";
import { requirePage } from "@/lib/session";

const MONTH = new Intl.DateTimeFormat("id-ID", { month: "short", year: "2-digit", timeZone: "UTC" });
const PCT = new Intl.NumberFormat("id-ID", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const pct = (part: number, whole: number) => (whole ? `${PCT.format((part / whole) * 100)} %` : "–");

export default async function FnbPage({ searchParams }: PageProps<"/fnb">) {
  const session = await requirePage("/fnb");
  const filters = parseFilters(await searchParams, "ytd");
  const [companies, pbjt, food, menu] = await Promise.all([
    query<{ company_id: number; name: string }>("companies", session),
    query<{ month: string; base: number; tax: number }>("pbjtMonthly", session, filters),
    query<{ month: string; sales: number; cogs: number }>("foodCostMonthly", session, filters),
    query<{ product_name: string; price: number; cost: number; food_cost_pct: number }>("menuCost", session, filters),
  ]);
  const sales = food.reduce((s, r) => s + num(r.sales), 0);
  const cogs = food.reduce((s, r) => s + num(r.cogs), 0);
  const base = pbjt.reduce((s, r) => s + num(r.base), 0);
  const tax = pbjt.reduce((s, r) => s + num(r.tax), 0);
  const rows = pbjt.map((r) => ({ month: MONTH.format(new Date(`${r.month}T00:00:00Z`)), base: num(r.base), tax: num(r.tax) }));

  return (
    <>
      <FilterBar filters={filters} companies={companies} controls={["range"]} />
      <div className="tiles">
        <StatTile label="Food cost" value={pct(cogs, sales)} note="HPP ÷ penjualan, perusahaan FnB, jurnal terposting" />
        <StatTile label="Penjualan" value={fmtCompact(sales)} note={`Rp ${fmtFull(sales)}`} />
        <StatTile label="HPP" value={fmtCompact(cogs)} note={`Rp ${fmtFull(cogs)}`} />
        <StatTile label="PBJT terutang" value={fmtCompact(tax)} note={`DPP Rp ${fmtFull(base)}`} />
      </div>
      <ChartCard
        title="PBJT per bulan"
        subtitle="DPP = baris yang dikenai pajak PBJT, pajak = baris pajak PBJT (jurnal terposting)"
        spec={
          rows.length
            ? {
                kind: "columns",
                categories: rows.map((r) => r.month),
                series: [{ name: "PBJT", values: rows.map((r) => r.tax) }],
              }
            : null
        }
        table={
          <DataTable
            columns={[
              { key: "month", label: "Bulan" },
              { key: "base", label: "DPP", kind: "number" },
              { key: "tax", label: "PBJT", kind: "number" },
            ]}
            rows={rows}
          />
        }
      />
      <section className="card">
        <h2>Food cost per menu</h2>
        <p className="muted">
          Biaya bahan per porsi dari resep (BoM kit) × harga pokok bahan saat ini, dibanding harga jual menu.
        </p>
        <DataTable
          columns={[
            { key: "product_name", label: "Menu" },
            { key: "price", label: "Harga jual", kind: "number" },
            { key: "cost", label: "Biaya bahan", kind: "number" },
            { key: "food_cost", label: "Food cost" },
          ]}
          rows={menu.map((r) => ({
            product_name: r.product_name,
            price: num(r.price),
            cost: num(r.cost),
            food_cost: num(r.price) ? `${PCT.format(num(r.food_cost_pct))} %` : "–",
          }))}
        />
      </section>
      <p className="muted small">
        DKI Jakarta: penjualan sampai Rp42 juta per bulan bukan objek PBJT (Perda DKI 1/2024). Daerah lain mengikuti
        Perda masing-masing. Angka dari pembukuan; rekap resmi di Odoo (Akuntansi → Laporan → Rekap PBJT &amp; Food Cost).
      </p>
    </>
  );
}
