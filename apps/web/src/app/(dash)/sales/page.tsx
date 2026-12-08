import { redirect } from "next/navigation";
import { ChartCard, StatTile } from "@/components/ChartCard";
import { DataTable } from "@/components/DataTable";
import { FilterBar } from "@/components/FilterBar";
import { query } from "@/lib/clickhouse";
import { parseFilters } from "@/lib/filters";
import { fmtCompact, fmtFull, num } from "@/lib/format";
import { fillDays, topN } from "@/lib/series";
import { getSession } from "@/lib/session";

type Amount = { revenue: number };

export default async function SalesPage({ searchParams }: PageProps<"/sales">) {
  const session = await getSession();
  if (!session) redirect("/login");
  const filters = parseFilters(await searchParams, "90d");
  const [companies, [summary], byDay, byCategory, bySalesperson] = await Promise.all([
    query<{ company_id: number; name: string }>("companies", session),
    query<{ revenue: number; orders: string }>("salesSummary", session, filters),
    query<Amount & { day: string }>("salesByDay", session, filters),
    query<Amount & { category: string }>("salesByCategory", session, filters),
    query<Amount & { salesperson: string }>("salesBySalesperson", session, filters),
  ]);
  const revenue = num(summary?.revenue);
  const orders = num(summary?.orders);
  const days = fillDays(byDay.map((r) => [r.day, num(r.revenue)]));
  const categories = topN(byCategory.map((r) => [r.category || "Tanpa kategori", num(r.revenue)]), 8);
  const people = topN(bySalesperson.map((r) => [r.salesperson || "Tanpa sales", num(r.revenue)]), 10);

  return (
    <>
      <FilterBar filters={filters} companies={companies} controls={["range"]} />
      <div className="tiles">
        <StatTile label="Penjualan (sebelum pajak)" value={fmtCompact(revenue)} note={`Rp ${fmtFull(revenue)}`} />
        <StatTile label="Order terkonfirmasi" value={fmtFull(orders)} />
        <StatTile label="Rata-rata per order" value={fmtCompact(orders ? revenue / orders : 0)} />
      </div>
      <ChartCard
        title="Penjualan per hari"
        subtitle="Order terkonfirmasi, sebelum pajak"
        spec={days.length ? { kind: "line", points: days } : null}
        table={
          <DataTable
            columns={[
              { key: "day", label: "Tanggal", kind: "date" },
              { key: "revenue", label: "Penjualan", kind: "number" },
            ]}
            rows={days.map(([day, revenue]) => ({ day, revenue }))}
          />
        }
      />
      <div className="grid2">
        <ChartCard
          title="Per kategori produk"
          spec={categories.length ? { kind: "barH", categories: categories.map((c) => c[0]), values: categories.map((c) => c[1]) } : null}
          table={<PairTable label="Kategori" rows={categories} />}
        />
        <ChartCard
          title="Per salesperson"
          spec={people.length ? { kind: "barH", categories: people.map((c) => c[0]), values: people.map((c) => c[1]) } : null}
          table={<PairTable label="Salesperson" rows={people} />}
        />
      </div>
    </>
  );
}

function PairTable({ label, rows }: { label: string; rows: [string, number][] }) {
  return (
    <DataTable
      columns={[
        { key: "name", label },
        { key: "revenue", label: "Penjualan", kind: "number" },
      ]}
      rows={rows.map(([name, revenue]) => ({ name, revenue }))}
    />
  );
}
