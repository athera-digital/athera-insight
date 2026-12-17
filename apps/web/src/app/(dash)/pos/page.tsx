import { ChartCard, StatTile } from "@/components/ChartCard";
import { DataTable } from "@/components/DataTable";
import { FilterBar } from "@/components/FilterBar";
import { query } from "@/lib/clickhouse";
import { parseFilters } from "@/lib/filters";
import { fmtCompact, fmtFull, num } from "@/lib/format";
import { fillDays, topN } from "@/lib/series";
import { requirePage } from "@/lib/session";

const HOURS = Array.from({ length: 24 }, (_, h) => h);
const hourLabel = (h: number) => `${String(h).padStart(2, "0")}.00`;

export default async function PosPage({ searchParams }: PageProps<"/pos">) {
  const session = await requirePage("/pos");
  const filters = parseFilters(await searchParams, "30d");
  const [companies, [summary], byDay, byHour, byMethod] = await Promise.all([
    query<{ company_id: number; name: string }>("companies", session),
    query<{ revenue: number; total: number; orders: string }>("posSummary", session, filters),
    query<{ day: string; revenue: number }>("posByDay", session, filters),
    query<{ hour: number; revenue: number; orders: string }>("posByHour", session, filters),
    query<{ method_name: string; amount: number; payments: string }>("posByMethod", session, filters),
  ]);
  const revenue = num(summary?.revenue);
  const total = num(summary?.total);
  const orders = num(summary?.orders);
  const days = fillDays(byDay.map((r) => [r.day, num(r.revenue)]));
  // Every hour from the first to the last one with sales, so quiet hours show as gaps in the shape.
  const sold = byHour.map((r) => num(r.hour));
  const hours = sold.length ? HOURS.filter((h) => h >= Math.min(...sold) && h <= Math.max(...sold)) : [];
  const at = (h: number) => byHour.find((r) => num(r.hour) === h);
  const methods = topN(byMethod.map((r) => [r.method_name || "Tanpa nama", num(r.amount)]), 8);

  return (
    <>
      <FilterBar filters={filters} companies={companies} controls={["range"]} />
      <div className="tiles">
        <StatTile label="Penjualan POS (sebelum pajak)" value={fmtCompact(revenue)} note={`Rp ${fmtFull(revenue)}`} />
        <StatTile label="Termasuk pajak" value={fmtCompact(total)} note={`Rp ${fmtFull(total)}`} />
        <StatTile label="Transaksi" value={fmtFull(orders)} />
        <StatTile label="Rata-rata per transaksi" value={fmtCompact(orders ? revenue / orders : 0)} />
      </div>
      <ChartCard
        title="Penjualan POS per hari"
        subtitle="Transaksi lunas dan terposting, sebelum pajak; retur mengurangi"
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
          title="Per jam"
          subtitle="Jam lokal (WIB), sebelum pajak"
          spec={
            hours.length
              ? {
                  kind: "columns",
                  categories: hours.map(hourLabel),
                  series: [{ name: "Penjualan", values: hours.map((h) => num(at(h)?.revenue)) }],
                }
              : null
          }
          table={
            <DataTable
              columns={[
                { key: "hour", label: "Jam" },
                { key: "orders", label: "Transaksi", kind: "number" },
                { key: "revenue", label: "Penjualan", kind: "number" },
              ]}
              rows={hours.map((h) => ({ hour: hourLabel(h), orders: num(at(h)?.orders), revenue: num(at(h)?.revenue) }))}
            />
          }
        />
        <ChartCard
          title="Per metode pembayaran"
          subtitle="Termasuk pajak; kembalian mengurangi tunai"
          spec={methods.length ? { kind: "barH", categories: methods.map((m) => m[0]), values: methods.map((m) => m[1]) } : null}
          table={
            <DataTable
              columns={[
                { key: "method_name", label: "Metode" },
                { key: "payments", label: "Pembayaran", kind: "number" },
                { key: "amount", label: "Jumlah", kind: "number" },
              ]}
              rows={byMethod.map((r) => ({ method_name: r.method_name, payments: num(r.payments), amount: num(r.amount) }))}
            />
          }
        />
      </div>
    </>
  );
}
