import { ChartCard, StatTile } from "@/components/ChartCard";
import { DataTable } from "@/components/DataTable";
import { FilterBar } from "@/components/FilterBar";
import { query } from "@/lib/clickhouse";
import { parseFilters } from "@/lib/filters";
import { fmtCompact, fmtFull, num } from "@/lib/format";
import { requirePage } from "@/lib/session";

const MONTH = new Intl.DateTimeFormat("id-ID", { month: "short", year: "2-digit", timeZone: "UTC" });
const M3 = new Intl.NumberFormat("id-ID", { maximumFractionDigits: 3 });
const STATE: Record<string, string> = { posted: "Terposting", draft: "Draf" };

export default async function ThreePlPage({ searchParams }: PageProps<"/3pl">) {
  const session = await requirePage("/3pl");
  const filters = parseFilters(await searchParams, "ytd");
  const [companies, monthly, billings, storage] = await Promise.all([
    query<{ company_id: number; name: string }>("companies", session),
    query<{ month: string; posted: number; draft: number }>("tplBillingMonthly", session, filters),
    query<{
      partner_name: string;
      contract_name: string;
      date_from: string;
      date_to: string;
      invoice_name: string;
      invoice_state: string;
      amount_untaxed: number;
    }>("tplBillings", session, filters),
    query<{
      partner_name: string;
      days: number;
      pallet_days: number;
      m3_days: number;
      last_pallets: number;
      last_volume: number;
      last_date: string;
    }>("tplStorageByOwner", session, filters),
  ]);
  const rows = monthly.map((r) => ({
    month: MONTH.format(new Date(`${r.month}T00:00:00Z`)),
    posted: num(r.posted),
    draft: num(r.draft),
  }));
  const posted = rows.reduce((s, r) => s + r.posted, 0);
  const draft = rows.reduce((s, r) => s + r.draft, 0);
  const owners = new Set(billings.map((b) => b.partner_name)).size;
  const pallets = storage.reduce((s, r) => s + num(r.last_pallets), 0);

  return (
    <>
      <FilterBar filters={filters} companies={companies} controls={["range"]} />
      <div className="tiles">
        <StatTile label="Tagihan terposting" value={fmtCompact(posted)} note={`Rp ${fmtFull(posted)}`} />
        <StatTile label="Tagihan draf" value={fmtCompact(draft)} note={`Rp ${fmtFull(draft)}`} />
        <StatTile label="Pelanggan ditagih" value={fmtFull(owners)} note="pemilik stok" />
        <StatTile label="Palet tersimpan" value={fmtFull(pallets)} note="snapshot terakhir" />
      </div>
      <ChartCard
        title="Tagihan 3PL per bulan"
        subtitle="Jumlah invoice (belum termasuk pajak) per periode tagihan; invoice batal tidak dihitung"
        spec={
          rows.length
            ? {
                kind: "columns",
                categories: rows.map((r) => r.month),
                series: [
                  { name: "Terposting", values: rows.map((r) => r.posted) },
                  { name: "Draf", values: rows.map((r) => r.draft) },
                ],
              }
            : null
        }
        table={
          <DataTable
            columns={[
              { key: "month", label: "Bulan" },
              { key: "posted", label: "Terposting", kind: "number" },
              { key: "draft", label: "Draf", kind: "number" },
            ]}
            rows={rows}
          />
        }
      />
      <section className="card">
        <h2>Tagihan per pelanggan</h2>
        <DataTable
          columns={[
            { key: "partner", label: "Pelanggan" },
            { key: "contract", label: "Kontrak" },
            { key: "from", label: "Dari", kind: "date" },
            { key: "to", label: "Sampai", kind: "date" },
            { key: "invoice", label: "Invoice" },
            { key: "state", label: "Status" },
            { key: "amount", label: "Jumlah", kind: "number" },
          ]}
          rows={billings.map((b) => ({
            partner: b.partner_name,
            contract: b.contract_name,
            from: b.date_from,
            to: b.date_to,
            invoice: b.invoice_name,
            state: STATE[b.invoice_state] ?? b.invoice_state,
            amount: num(b.amount_untaxed),
          }))}
        />
      </section>
      <section className="card">
        <h2>Penyimpanan per pelanggan</h2>
        <p className="muted">Dari snapshot harian stok akhir hari (dasar biaya simpan).</p>
        <DataTable
          columns={[
            { key: "partner", label: "Pelanggan" },
            { key: "days", label: "Hari", kind: "number" },
            { key: "pallet_days", label: "Palet-hari", kind: "number" },
            { key: "m3_days", label: "m³-hari" },
            { key: "last_pallets", label: "Palet terakhir", kind: "number" },
            { key: "last_volume", label: "m³ terakhir" },
            { key: "last_date", label: "Tanggal terakhir", kind: "date" },
          ]}
          rows={storage.map((r) => ({
            partner: r.partner_name,
            days: num(r.days),
            pallet_days: num(r.pallet_days),
            m3_days: M3.format(num(r.m3_days)),
            last_pallets: num(r.last_pallets),
            last_volume: M3.format(num(r.last_volume)),
            last_date: r.last_date,
          }))}
        />
      </section>
      <p className="muted small">
        Angka dari tagihan 3PL di Odoo (Inventory → 3PL → Tagihan); rincian per tagihan ada di XLSX lampiran
        invoice.
      </p>
    </>
  );
}
