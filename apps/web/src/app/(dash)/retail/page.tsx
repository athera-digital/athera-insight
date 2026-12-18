import { ChartCard, StatTile } from "@/components/ChartCard";
import { DataTable } from "@/components/DataTable";
import { FilterBar } from "@/components/FilterBar";
import { query } from "@/lib/clickhouse";
import { parseFilters } from "@/lib/filters";
import { fmtCompact, fmtFull, num } from "@/lib/format";
import { requirePage } from "@/lib/session";

const MONTH = new Intl.DateTimeFormat("id-ID", { month: "short", year: "2-digit", timeZone: "UTC" });
// Lampiran SPT Masa PPN per kode transaksi (athera_retail TRX_LABELS)
const TRX: Record<string, string> = {
  Normal: "Normal (I.A.5)",
  "07": "Tidak dipungut (I.A.9)",
  "08": "Dibebaskan (I.A.9)",
  NoVAT: "Bukan objek PPN (I.B)",
};

type Sums = { base: number; other_base: number; vat: number; stlg: number; booked_tax: number };

export default async function RetailPage({ searchParams }: PageProps<"/retail">) {
  const session = await requirePage("/retail");
  const filters = parseFilters(await searchParams, "ytd");
  const [companies, monthly, byShop, [left]] = await Promise.all([
    query<{ company_id: number; name: string }>("companies", session),
    query<Sums & { month: string }>("ppnDigunggungMonthly", session, filters),
    query<Omit<Sums, "stlg"> & { shop: string; trx_code: string; good_service: string }>(
      "ppnDigunggungByShop",
      session,
      filters,
    ),
    query<{ invoiced_orders: string; collector_orders: string }>("ppnDigunggungLeftOut", session, filters),
  ]);
  const total = (k: keyof Sums) => monthly.reduce((s, r) => s + num(r[k]), 0);
  const rows = monthly.map((r) => ({
    month: MONTH.format(new Date(`${r.month}T00:00:00Z`)),
    base: num(r.base),
    other_base: num(r.other_base),
    vat: num(r.vat),
    stlg: num(r.stlg),
    booked_tax: num(r.booked_tax),
  }));
  const invoiced = num(left?.invoiced_orders);
  const collector = num(left?.collector_orders);

  return (
    <>
      <FilterBar filters={filters} companies={companies} controls={["range"]} />
      <div className="tiles">
        <StatTile label="DPP penjualan POS" value={fmtCompact(total("base"))} note={`Rp ${fmtFull(total("base"))}`} />
        <StatTile label="DPP nilai lain" value={fmtCompact(total("other_base"))} note="11/12 × DPP barang non-mewah" />
        <StatTile label="PPN 12 %" value={fmtCompact(total("vat"))} note={`Rp ${fmtFull(total("vat"))}`} />
        <StatTile label="PPN tercatat di struk" value={fmtCompact(total("booked_tax"))} note={`Rp ${fmtFull(total("booked_tax"))}`} />
      </div>
      <ChartCard
        title="PPN digunggung per bulan"
        subtitle="Struk POS lunas tanpa faktur sendiri; dibulatkan per hari, toko, dan kode transaksi seperti rekap Odoo"
        spec={
          rows.length
            ? {
                kind: "columns",
                categories: rows.map((r) => r.month),
                series: [
                  { name: "PPN 12 %", values: rows.map((r) => r.vat) },
                  { name: "PPN tercatat", values: rows.map((r) => r.booked_tax) },
                ],
              }
            : null
        }
        table={
          <DataTable
            columns={[
              { key: "month", label: "Bulan" },
              { key: "base", label: "DPP", kind: "number" },
              { key: "other_base", label: "DPP nilai lain", kind: "number" },
              { key: "vat", label: "PPN 12 %", kind: "number" },
              { key: "stlg", label: "PPnBM", kind: "number" },
              { key: "booked_tax", label: "PPN tercatat", kind: "number" },
            ]}
            rows={rows}
          />
        }
      />
      <section className="card">
        <h2>Per toko dan kode transaksi</h2>
        <p className="muted">
          Tidak termasuk: {fmtFull(invoiced)} pesanan dengan faktur sendiri (dilaporkan lewat faktur biasa)
          {collector ? `, ${fmtFull(collector)} pesanan dengan pajak pemungut PPN` : ""}.
        </p>
        <DataTable
          columns={[
            { key: "shop", label: "Toko (POS)" },
            { key: "trx", label: "Kode" },
            { key: "goods", label: "Jenis" },
            { key: "base", label: "DPP", kind: "number" },
            { key: "other_base", label: "DPP nilai lain", kind: "number" },
            { key: "vat", label: "PPN 12 %", kind: "number" },
            { key: "booked_tax", label: "PPN tercatat", kind: "number" },
          ]}
          rows={byShop.map((r) => ({
            shop: r.shop,
            trx: TRX[r.trx_code] ?? r.trx_code,
            goods: r.good_service === "A" ? "Barang" : "Jasa",
            base: num(r.base),
            other_base: num(r.other_base),
            vat: num(r.vat),
            booked_tax: num(r.booked_tax),
          }))}
        />
      </section>
      <p className="muted small">
        Angka dari struk POS, bukan laporan SPT. File XML Coretax dibuat di Odoo (Akuntansi → Laporan → PPN
        Digunggung (POS)).
      </p>
    </>
  );
}
