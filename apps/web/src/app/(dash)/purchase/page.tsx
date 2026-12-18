import { ChartCard, StatTile } from "@/components/ChartCard";
import { DataTable } from "@/components/DataTable";
import { FilterBar } from "@/components/FilterBar";
import { query } from "@/lib/clickhouse";
import { parseFilters } from "@/lib/filters";
import { fmtCompact, fmtFull, num } from "@/lib/format";
import { topN } from "@/lib/series";
import { requirePage } from "@/lib/session";

const MONTH = new Intl.DateTimeFormat("id-ID", { month: "short", year: "2-digit", timeZone: "UTC" });

export default async function PurchasePage({ searchParams }: PageProps<"/purchase">) {
  const session = await requirePage("/purchase");
  const filters = parseFilters(await searchParams, "ytd");
  const [companies, monthly, byVendor, open] = await Promise.all([
    query<{ company_id: number; name: string }>("companies", session),
    query<{ month: string; spend: number; orders: number }>("purchaseMonthly", session, filters),
    query<{ vendor: string; orders: number; spend: number }>("purchaseByVendor", session, filters),
    query<{
      order_ref: string;
      vendor: string;
      date_approve: string;
      date_planned: string | null;
      amount: number;
      amount_open: number;
      is_late: number;
    }>("purchaseOpen", session, filters),
  ]);
  const rows = monthly.map((r) => ({
    month: MONTH.format(new Date(`${r.month}T00:00:00Z`)),
    spend: num(r.spend),
    orders: num(r.orders),
  }));
  const spend = rows.reduce((s, r) => s + r.spend, 0);
  const openValue = open.reduce((s, r) => s + num(r.amount_open), 0);
  const late = open.filter((r) => num(r.is_late)).length;
  const vendors = topN(byVendor.map((r) => [r.vendor || "Tanpa vendor", num(r.spend)]), 10);

  return (
    <>
      <FilterBar filters={filters} companies={companies} controls={["range"]} />
      <div className="tiles">
        <StatTile label="Belanja (PO dikonfirmasi)" value={fmtCompact(spend)} note={`Rp ${fmtFull(spend)}`} />
        <StatTile label="PO belum diterima penuh" value={fmtFull(open.length)} note="saat ini" />
        <StatTile label="Nilai belum diterima" value={fmtCompact(openValue)} note={`Rp ${fmtFull(openValue)}`} />
        <StatTile label="Penerimaan terlambat" value={fmtFull(late)} note="lewat tanggal rencana terima" />
      </div>
      <ChartCard
        title="Belanja per bulan"
        subtitle="PO dikonfirmasi menurut tanggal order, belum termasuk pajak, mata uang perusahaan"
        spec={
          rows.length
            ? { kind: "columns", categories: rows.map((r) => r.month), series: [{ name: "Belanja", values: rows.map((r) => r.spend) }] }
            : null
        }
        table={
          <DataTable
            columns={[
              { key: "month", label: "Bulan" },
              { key: "orders", label: "PO", kind: "number" },
              { key: "spend", label: "Belanja", kind: "number" },
            ]}
            rows={rows}
          />
        }
      />
      <ChartCard
        title="Belanja per vendor"
        subtitle="Periode terpilih"
        spec={vendors.length ? { kind: "barH", categories: vendors.map(([v]) => v), values: vendors.map(([, x]) => x) } : null}
        table={
          <DataTable
            columns={[
              { key: "vendor", label: "Vendor" },
              { key: "orders", label: "PO", kind: "number" },
              { key: "spend", label: "Belanja", kind: "number" },
            ]}
            rows={byVendor.map((r) => ({ vendor: r.vendor, orders: num(r.orders), spend: num(r.spend) }))}
          />
        }
      />
      <section className="card">
        <h2>PO belum diterima penuh</h2>
        <p className="muted">
          Saat ini, semua periode. Terlambat = sama dengan filter &quot;Late Receipts&quot; Odoo: tanggal rencana terima
          sudah lewat dan penerimaan masih terbuka.
        </p>
        <DataTable
          columns={[
            { key: "order", label: "PO" },
            { key: "vendor", label: "Vendor" },
            { key: "approved", label: "Tanggal order", kind: "date" },
            { key: "planned", label: "Rencana terima", kind: "date" },
            { key: "status", label: "Status" },
            { key: "amount", label: "Nilai PO", kind: "number" },
            { key: "open", label: "Belum diterima", kind: "number" },
          ]}
          rows={open.map((r) => ({
            order: r.order_ref,
            vendor: r.vendor,
            approved: r.date_approve,
            planned: r.date_planned ?? "",
            status: num(r.is_late) ? "Terlambat" : "Menunggu",
            amount: num(r.amount),
            open: num(r.amount_open),
          }))}
        />
      </section>
    </>
  );
}
