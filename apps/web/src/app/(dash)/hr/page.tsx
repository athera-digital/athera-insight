import { ChartCard, StatTile } from "@/components/ChartCard";
import { DataTable } from "@/components/DataTable";
import { FilterBar } from "@/components/FilterBar";
import { query } from "@/lib/clickhouse";
import { parseFilters } from "@/lib/filters";
import { fmtFull, num } from "@/lib/format";
import { topN } from "@/lib/series";
import { requirePage } from "@/lib/session";

const MONTH = new Intl.DateTimeFormat("id-ID", { month: "short", year: "2-digit", timeZone: "UTC" });

export default async function HrPage({ searchParams }: PageProps<"/hr">) {
  const session = await requirePage("/hr");
  const filters = parseFilters(await searchParams, "ytd");
  const [companies, now, monthly] = await Promise.all([
    query<{ company_id: number; name: string }>("companies", session),
    query<{ department: string; job: string; employees: number }>("hrNow", session, filters),
    query<{ month: string; headcount: number; joiners: number; leavers: number }>("hrMonthly", session, filters),
  ]);
  const rows = monthly.map((r) => ({
    month: MONTH.format(new Date(`${r.month}T00:00:00Z`)),
    headcount: num(r.headcount),
    joiners: num(r.joiners),
    leavers: num(r.leavers),
  }));
  const employed = now.reduce((s, r) => s + num(r.employees), 0);
  const joiners = rows.reduce((s, r) => s + r.joiners, 0);
  const leavers = rows.reduce((s, r) => s + r.leavers, 0);
  const perDept = new Map<string, number>();
  for (const r of now) perDept.set(r.department || "Tanpa departemen", (perDept.get(r.department || "Tanpa departemen") ?? 0) + num(r.employees));
  const depts = topN([...perDept], 10);

  return (
    <>
      <FilterBar filters={filters} companies={companies} controls={["range"]} />
      <div className="tiles">
        <StatTile label="Karyawan aktif" value={fmtFull(employed)} note="saat ini, sama dengan daftar Karyawan Odoo" />
        <StatTile label="Karyawan masuk" value={fmtFull(joiners)} note="periode terpilih" />
        <StatTile label="Karyawan keluar" value={fmtFull(leavers)} note="periode terpilih, tanggal keluar" />
      </div>
      <ChartCard
        title="Jumlah karyawan per bulan"
        subtitle="Akhir bulan (bulan berjalan: hari ini), maksimal 60 bulan terakhir periode"
        spec={
          rows.length
            ? { kind: "columns", categories: rows.map((r) => r.month), series: [{ name: "Karyawan", values: rows.map((r) => r.headcount) }] }
            : null
        }
        table={
          <DataTable
            columns={[
              { key: "month", label: "Bulan" },
              { key: "headcount", label: "Jumlah karyawan", kind: "number" },
            ]}
            rows={rows}
          />
        }
      />
      <ChartCard
        title="Karyawan masuk dan keluar"
        subtitle="Per bulan, menurut tanggal masuk dan tanggal keluar"
        spec={
          rows.length
            ? {
                kind: "columns",
                categories: rows.map((r) => r.month),
                series: [
                  { name: "Masuk", values: rows.map((r) => r.joiners) },
                  { name: "Keluar", values: rows.map((r) => r.leavers) },
                ],
              }
            : null
        }
        table={
          <DataTable
            columns={[
              { key: "month", label: "Bulan" },
              { key: "joiners", label: "Masuk", kind: "number" },
              { key: "leavers", label: "Keluar", kind: "number" },
            ]}
            rows={rows}
          />
        }
      />
      <ChartCard
        title="Karyawan aktif per departemen"
        subtitle="Saat ini"
        spec={depts.length ? { kind: "barH", categories: depts.map(([d]) => d), values: depts.map(([, x]) => x) } : null}
        table={
          <DataTable
            columns={[
              { key: "department", label: "Departemen" },
              { key: "job", label: "Jabatan" },
              { key: "employees", label: "Karyawan", kind: "number" },
            ]}
            rows={now.map((r) => ({
              department: r.department || "Tanpa departemen",
              job: r.job || "Tanpa jabatan",
              employees: num(r.employees),
            }))}
          />
        }
      />
      <p className="muted">Tanpa nama atau data pribadi karyawan: hanya jumlah per departemen dan jabatan.</p>
    </>
  );
}
