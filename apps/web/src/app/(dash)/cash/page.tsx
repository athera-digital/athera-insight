import { ChartCard, StatTile } from "@/components/ChartCard";
import { DataTable } from "@/components/DataTable";
import { FilterBar } from "@/components/FilterBar";
import { query } from "@/lib/clickhouse";
import { parseFilters } from "@/lib/filters";
import { fmtCompact, fmtFull, num } from "@/lib/format";
import { fillDays, runningBalance } from "@/lib/series";
import { requirePage } from "@/lib/session";

type Flow = { inflow: number; outflow: number };

export default async function CashPage({ searchParams }: PageProps<"/cash">) {
  const session = await requirePage("/cash");
  const filters = parseFilters(await searchParams, "90d");
  const [companies, [summary], byDay, accounts] = await Promise.all([
    query<{ company_id: number; name: string }>("companies", session),
    query<Flow & { opening: number; closing: number }>("cashSummary", session, filters),
    query<Flow & { day: string; net: number }>("cashByDay", session, filters),
    query<Flow & { account_code: string; account_name: string; balance: number }>("cashByAccount", session, filters),
  ]);
  const opening = num(summary?.opening);
  const inflow = num(summary?.inflow);
  const outflow = num(summary?.outflow);
  const closing = num(summary?.closing);
  const balance = runningBalance(opening, fillDays(byDay.map((r) => [r.day, num(r.net)])));

  return (
    <>
      <FilterBar filters={filters} companies={companies} controls={["range"]} />
      <div className="tiles">
        <StatTile label="Saldo akhir" value={fmtCompact(closing)} note={`Rp ${fmtFull(closing)}`} />
        <StatTile label="Uang masuk" value={fmtCompact(inflow)} note={`Rp ${fmtFull(inflow)}`} />
        <StatTile label="Uang keluar" value={fmtCompact(outflow)} note={`Rp ${fmtFull(outflow)}`} />
        <StatTile label="Saldo awal" value={fmtCompact(opening)} note={`Rp ${fmtFull(opening)}`} />
      </div>
      <ChartCard
        title="Saldo kas & bank per hari"
        subtitle="Semua akun kas dan bank, jurnal terposting"
        spec={balance.length ? { kind: "line", points: balance, label: "saldo" } : null}
        table={
          <DataTable
            columns={[
              { key: "day", label: "Tanggal", kind: "date" },
              { key: "inflow", label: "Masuk", kind: "number" },
              { key: "outflow", label: "Keluar", kind: "number" },
            ]}
            rows={byDay.map((r) => ({ day: r.day, inflow: num(r.inflow), outflow: num(r.outflow) }))}
          />
        }
      />
      <section className="card">
        <h2>Per akun</h2>
        <p className="muted">Masuk dan keluar dalam periode; saldo per tanggal akhir. Transfer antarakun tercatat di keduanya.</p>
        <DataTable
          columns={[
            { key: "account_code", label: "Kode" },
            { key: "account_name", label: "Akun" },
            { key: "inflow", label: "Masuk", kind: "number" },
            { key: "outflow", label: "Keluar", kind: "number" },
            { key: "balance", label: "Saldo", kind: "number" },
          ]}
          rows={accounts}
        />
      </section>
    </>
  );
}
