import { redirect } from "next/navigation";
import { ChartCard, StatTile } from "@/components/ChartCard";
import { DataTable } from "@/components/DataTable";
import { FilterBar } from "@/components/FilterBar";
import { query } from "@/lib/clickhouse";
import { parseFilters } from "@/lib/filters";
import { fmtCompact, fmtFull, num } from "@/lib/format";
import { AGING_BUCKETS, AGING_LABELS } from "@/lib/series";
import { getSession } from "@/lib/session";

type Invoice = {
  company_id: number;
  name: string;
  partner_name: string;
  invoice_date: string;
  invoice_date_due: string;
  days_overdue: number;
  total: number;
  residual: number;
};

export default async function ReceivablesPage({ searchParams }: PageProps<"/receivables">) {
  const session = await getSession();
  if (!session) redirect("/login");
  const filters = parseFilters(await searchParams, "all");
  const scope = { company: filters.company, side: filters.side };
  const [companies, buckets, invoices] = await Promise.all([
    query<{ company_id: number; name: string }>("companies", session),
    query<{ aging_bucket: string; invoices: string; residual: number }>("agingBuckets", session, scope),
    query<Invoice>("openInvoices", session, scope),
  ]);
  const byBucket = new Map(buckets.map((b) => [b.aging_bucket, b]));
  const rows = AGING_BUCKETS.map((b) => ({
    bucket: AGING_LABELS[b],
    invoices: num(byBucket.get(b)?.invoices),
    residual: num(byBucket.get(b)?.residual),
  }));
  const total = rows.reduce((s, r) => s + r.residual, 0);
  const overdue = total - rows[0].residual;
  const count = rows.reduce((s, r) => s + r.invoices, 0);
  const noun = filters.side === "payable" ? "Utang" : "Piutang";
  const companyName = new Map(companies.map((c) => [c.company_id, c.name]));

  return (
    <>
      <FilterBar filters={filters} companies={companies} controls={["side"]} />
      <div className="tiles">
        <StatTile label={`${noun} terbuka`} value={fmtCompact(total)} note={`Rp ${fmtFull(total)} · ${count} faktur`} />
        <StatTile label="Sudah jatuh tempo" value={fmtCompact(overdue)} note={total ? `${Math.round((overdue / total) * 100)}% dari total` : undefined} />
      </div>
      <ChartCard
        title={`Umur ${noun.toLowerCase()}`}
        subtitle="Sisa tagihan faktur terposting, per lama lewat jatuh tempo (hari ini)"
        spec={count ? { kind: "barH", categories: rows.map((r) => r.bucket), values: rows.map((r) => r.residual) } : null}
        table={
          <DataTable
            columns={[
              { key: "bucket", label: "Umur" },
              { key: "invoices", label: "Faktur", kind: "number" },
              { key: "residual", label: "Sisa", kind: "number" },
            ]}
            rows={rows}
          />
        }
      />
      <section className="card">
        <h2>Faktur terbuka</h2>
        <p className="muted">Paling lama lewat jatuh tempo dulu (maks. 200)</p>
        <DataTable
          columns={[
            ...(companies.length > 1 ? [{ key: "company" as const, label: "Perusahaan" }] : []),
            { key: "name", label: "Nomor" },
            { key: "partner_name", label: filters.side === "payable" ? "Pemasok" : "Pelanggan" },
            { key: "invoice_date", label: "Tanggal", kind: "date" },
            { key: "invoice_date_due", label: "Jatuh tempo", kind: "date" },
            { key: "days_overdue", label: "Hari lewat", kind: "number" },
            { key: "total", label: "Total", kind: "number" },
            { key: "residual", label: "Sisa", kind: "number" },
          ]}
          rows={invoices.map((i) => ({ ...i, company: companyName.get(i.company_id) ?? "" }))}
          empty={`Tidak ada ${noun.toLowerCase()} terbuka.`}
        />
      </section>
    </>
  );
}
