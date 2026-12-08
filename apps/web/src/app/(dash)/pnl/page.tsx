import { redirect } from "next/navigation";
import { ChartCard, StatTile } from "@/components/ChartCard";
import { DataTable } from "@/components/DataTable";
import { FilterBar } from "@/components/FilterBar";
import { query } from "@/lib/clickhouse";
import { parseFilters } from "@/lib/filters";
import { fmtCompact, fmtFull, num } from "@/lib/format";
import { getSession } from "@/lib/session";

const MONTH = new Intl.DateTimeFormat("id-ID", { month: "short", year: "2-digit", timeZone: "UTC" });

export default async function PnlPage({ searchParams }: PageProps<"/pnl">) {
  const session = await getSession();
  if (!session) redirect("/login");
  const filters = parseFilters(await searchParams, "12m");
  const [companies, monthly, accounts] = await Promise.all([
    query<{ company_id: number; name: string }>("companies", session),
    query<{ month: string; internal_group: string; amount: number }>("pnlMonthly", session, filters),
    query<{ internal_group: string; account_code: string; account_name: string; amount: number }>(
      "pnlAccounts",
      session,
      filters,
    ),
  ]);
  // amount > 0 = income, < 0 = expense (v_pl_monthly); the chart shows both as positive heights on one axis.
  const months = [...new Set(monthly.map((r) => r.month))];
  const sum = (m: string, g: string) =>
    monthly.filter((r) => r.month === m && r.internal_group === g).reduce((s, r) => s + num(r.amount), 0);
  const rows = months.map((m) => ({
    month: MONTH.format(new Date(`${m}T00:00:00Z`)),
    income: sum(m, "income"),
    expense: -sum(m, "expense"),
    net: sum(m, "income") + sum(m, "expense"),
  }));
  const income = rows.reduce((s, r) => s + r.income, 0);
  const expense = rows.reduce((s, r) => s + r.expense, 0);
  const net = income - expense;

  return (
    <>
      <FilterBar filters={filters} companies={companies} controls={["range"]} />
      <div className="tiles">
        <StatTile label="Pendapatan" value={fmtCompact(income)} note={`Rp ${fmtFull(income)}`} />
        <StatTile label="Beban" value={fmtCompact(expense)} note={`Rp ${fmtFull(expense)}`} />
        <StatTile
          label={net >= 0 ? "Laba bersih" : "Rugi bersih"}
          value={fmtCompact(Math.abs(net))}
          note={income ? `Margin ${Math.round((net / income) * 100)}%` : undefined}
        />
      </div>
      <ChartCard
        title="Pendapatan dan beban per bulan"
        subtitle="Jurnal terposting"
        spec={
          rows.length
            ? {
                kind: "columns",
                categories: rows.map((r) => r.month),
                series: [
                  { name: "Pendapatan", values: rows.map((r) => r.income) },
                  { name: "Beban", values: rows.map((r) => r.expense) },
                ],
              }
            : null
        }
        table={
          <DataTable
            columns={[
              { key: "month", label: "Bulan" },
              { key: "income", label: "Pendapatan", kind: "number" },
              { key: "expense", label: "Beban", kind: "number" },
              { key: "net", label: "Laba (rugi)", kind: "number" },
            ]}
            rows={rows}
          />
        }
      />
      <section className="card">
        <h2>Per akun</h2>
        <p className="muted">Pendapatan positif, beban negatif</p>
        <DataTable
          columns={[
            { key: "account_code", label: "Kode" },
            { key: "account_name", label: "Akun" },
            { key: "amount", label: "Jumlah", kind: "number" },
          ]}
          rows={accounts}
        />
      </section>
    </>
  );
}
