import { ChartCard, StatTile } from "@/components/ChartCard";
import { DataTable } from "@/components/DataTable";
import { FilterBar } from "@/components/FilterBar";
import { query } from "@/lib/clickhouse";
import { parseFilters } from "@/lib/filters";
import { fmtDate, fmtFull, num } from "@/lib/format";
import { fillDays } from "@/lib/series";
import { requirePage } from "@/lib/session";

// athera_laundry STATES (open ones only: done and cancel are not in v_laundry_open)
const STAGES: [string, string][] = [
  ["received", "Diterima"],
  ["washing", "Dicuci"],
  ["ironing", "Disetrika"],
  ["ready", "Siap diambil"],
];
const STAGE = Object.fromEntries(STAGES);
const KG = new Intl.NumberFormat("id-ID", { maximumFractionDigits: 2 });
const when = (v: string | null) => (v ? `${fmtDate(v)} ${String(v).slice(11, 16)}` : "");

export default async function LaundryPage({ searchParams }: PageProps<"/laundry">) {
  const session = await requirePage("/laundry");
  const filters = parseFilters(await searchParams, "30d");
  const [companies, stages, attention, received] = await Promise.all([
    query<{ company_id: number; name: string }>("companies", session),
    query<{ state: string; tickets: number; kg: number; items: number; late: number; unclaimed: number }>(
      "laundryStages",
      session,
      filters,
    ),
    query<{
      ticket: string;
      partner_name: string;
      service_level: string;
      state: string;
      date_promised: string | null;
      date_ready: string | null;
      days_waiting: number;
      is_late: number;
      is_unclaimed: number;
    }>("laundryAttention", session, filters),
    query<{ day: string; tickets: number; kg: number; items: number }>("laundryReceivedDaily", session, filters),
  ]);
  const by = Object.fromEntries(stages.map((s) => [s.state, s]));
  const sum = (k: "tickets" | "late" | "unclaimed", states = STAGES.map(([s]) => s)) =>
    states.reduce((t, s) => t + num(by[s]?.[k]), 0);
  const inProcess = sum("tickets", ["received", "washing", "ironing"]);

  return (
    <>
      <FilterBar filters={filters} companies={companies} controls={["range"]} />
      <div className="tiles">
        <StatTile label="Sedang diproses" value={fmtFull(inProcess)} note="diterima, dicuci, disetrika" />
        <StatTile label="Terlambat" value={fmtFull(sum("late"))} note="lewat janji selesai" />
        <StatTile label="Siap diambil" value={fmtFull(num(by.ready?.tickets))} note="menunggu pelanggan" />
        <StatTile label="Belum diambil" value={fmtFull(sum("unclaimed"))} note="lewat batas hari perusahaan" />
      </div>
      <ChartCard
        title="Tiket terbuka per tahap"
        subtitle="Saat ini, semua tiket yang belum diambil atau batal"
        spec={
          stages.length
            ? { kind: "barH", categories: STAGES.map(([, l]) => l), values: STAGES.map(([s]) => num(by[s]?.tickets)) }
            : null
        }
        table={
          <DataTable
            columns={[
              { key: "stage", label: "Tahap" },
              { key: "tickets", label: "Tiket", kind: "number" },
              { key: "kg", label: "Kg" },
              { key: "items", label: "Potong", kind: "number" },
              { key: "late", label: "Terlambat", kind: "number" },
            ]}
            rows={STAGES.map(([s, label]) => ({
              stage: label,
              tickets: num(by[s]?.tickets),
              kg: KG.format(num(by[s]?.kg)),
              items: num(by[s]?.items),
              late: num(by[s]?.late),
            }))}
          />
        }
      />
      <section className="card">
        <h2>Perlu tindakan</h2>
        <p className="muted">
          Terlambat: masih diproses setelah janji selesai. Belum diambil: siap lebih lama dari batas hari di pengaturan
          perusahaan. Sisa tagihan per tiket ada di Odoo (Laundry → Belum diambil).
        </p>
        <DataTable
          columns={[
            { key: "ticket", label: "Tiket" },
            { key: "partner", label: "Pelanggan" },
            { key: "level", label: "Layanan" },
            { key: "stage", label: "Tahap" },
            { key: "reason", label: "Status" },
            { key: "promised", label: "Janji selesai" },
            { key: "ready", label: "Siap sejak" },
            { key: "days", label: "Hari menunggu", kind: "number" },
          ]}
          rows={attention.map((r) => ({
            ticket: r.ticket,
            partner: r.partner_name,
            level: r.service_level,
            stage: STAGE[r.state] ?? r.state,
            reason: num(r.is_unclaimed) ? "Belum diambil" : "Terlambat",
            promised: when(r.date_promised),
            ready: when(r.date_ready),
            days: num(r.days_waiting),
          }))}
        />
      </section>
      <ChartCard
        title="Tiket diterima per hari"
        subtitle="Tanggal terima, tanpa tiket batal"
        spec={
          received.length
            ? { kind: "line", points: fillDays(received.map((r) => [r.day, num(r.tickets)])), label: "Tiket" }
            : null
        }
        table={
          <DataTable
            columns={[
              { key: "day", label: "Tanggal", kind: "date" },
              { key: "tickets", label: "Tiket", kind: "number" },
              { key: "kg", label: "Kg" },
              { key: "items", label: "Potong", kind: "number" },
            ]}
            rows={received.map((r) => ({ day: r.day, tickets: num(r.tickets), kg: KG.format(num(r.kg)), items: num(r.items) }))}
          />
        }
      />
    </>
  );
}
