import { ChartCard, StatTile } from "@/components/ChartCard";
import { DataTable } from "@/components/DataTable";
import { FilterBar } from "@/components/FilterBar";
import { query } from "@/lib/clickhouse";
import { parseFilters } from "@/lib/filters";
import { fmtCompact, fmtFull, num } from "@/lib/format";
import { requirePage } from "@/lib/session";

const MONTH = new Intl.DateTimeFormat("id-ID", { month: "short", year: "2-digit", timeZone: "UTC" });
const KIND: Record<string, string> = {
  keluaran: "Pajak keluaran (penjualan)",
  masukan: "Pajak masukan (pembelian)",
  pph_final: "PPh Final UMKM dicatat",
  lain: "Pajak lain",
};

export default async function TaxPage({ searchParams }: PageProps<"/tax">) {
  const session = await requirePage("/tax");
  const filters = parseFilters(await searchParams, "ytd");
  const [companies, monthly, byName] = await Promise.all([
    query<{ company_id: number; name: string }>("companies", session),
    query<{ month: string; kind: string; amount: number }>("taxMonthly", session, filters),
    query<{ kind: string; tax_name: string; amount: number }>("taxByName", session, filters),
  ]);
  const total = (kind: string) => monthly.filter((r) => r.kind === kind).reduce((s, r) => s + num(r.amount), 0);
  const months = [...new Set(monthly.map((r) => r.month))];
  const at = (m: string, kind: string) =>
    monthly.filter((r) => r.month === m && r.kind === kind).reduce((s, r) => s + num(r.amount), 0);
  const rows = months.map((m) => ({
    month: MONTH.format(new Date(`${m}T00:00:00Z`)),
    keluaran: at(m, "keluaran"),
    masukan: at(m, "masukan"),
    pph_final: at(m, "pph_final"),
  }));
  const keluaran = total("keluaran");
  const masukan = total("masukan");

  return (
    <>
      <FilterBar filters={filters} companies={companies} controls={["range"]} />
      <div className="tiles">
        <StatTile label={KIND.keluaran} value={fmtCompact(keluaran)} note={`Rp ${fmtFull(keluaran)}`} />
        <StatTile label={KIND.masukan} value={fmtCompact(masukan)} note={`Rp ${fmtFull(masukan)}`} />
        <StatTile
          label={keluaran >= masukan ? "Selisih kurang bayar" : "Selisih lebih bayar"}
          value={fmtCompact(Math.abs(keluaran - masukan))}
          note="Keluaran − masukan, sebelum kompensasi"
        />
        <StatTile label={KIND.pph_final} value={fmtCompact(total("pph_final"))} note={`Rp ${fmtFull(total("pph_final"))}`} />
      </div>
      <ChartCard
        title="Pajak per bulan"
        subtitle="Baris pajak dari jurnal terposting; retur mengurangi"
        spec={
          rows.length
            ? {
                kind: "columns",
                categories: rows.map((r) => r.month),
                series: [
                  { name: "Keluaran", values: rows.map((r) => r.keluaran) },
                  { name: "Masukan", values: rows.map((r) => r.masukan) },
                ],
              }
            : null
        }
        table={
          <DataTable
            columns={[
              { key: "month", label: "Bulan" },
              { key: "keluaran", label: "Keluaran", kind: "number" },
              { key: "masukan", label: "Masukan", kind: "number" },
              { key: "pph_final", label: "PPh Final", kind: "number" },
            ]}
            rows={rows}
          />
        }
      />
      <section className="card">
        <h2>Per jenis pajak</h2>
        <p className="muted">Angka dari pembukuan, bukan laporan SPT. Cocokkan dengan e-Faktur/Coretax sebelum lapor.</p>
        <DataTable
          columns={[
            { key: "kind", label: "Kelompok" },
            { key: "tax_name", label: "Pajak" },
            { key: "amount", label: "Jumlah", kind: "number" },
          ]}
          rows={byName.map((r) => ({ ...r, kind: KIND[r.kind] ?? r.kind }))}
        />
      </section>
    </>
  );
}
