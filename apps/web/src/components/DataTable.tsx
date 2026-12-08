import { fmtDate, fmtFull } from "@/lib/format";

export type Column<R> = { key: keyof R & string; label: string; kind?: "text" | "number" | "date" };

export function DataTable<R extends Record<string, unknown>>({
  columns,
  rows,
  empty = "Belum ada data untuk filter ini.",
}: {
  columns: Column<R>[];
  rows: R[];
  empty?: string;
}) {
  if (rows.length === 0) return <p className="muted">{empty}</p>;
  return (
    <div className="table-wrap">
      <table>
        <thead>
          <tr>
            {columns.map((c) => (
              <th key={c.key} className={c.kind === "number" ? "num" : undefined}>
                {c.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              {columns.map((c) => (
                <td key={c.key} className={c.kind === "number" ? "num" : undefined}>
                  {c.kind === "number" ? fmtFull(r[c.key]) : c.kind === "date" ? fmtDate(r[c.key]) : String(r[c.key] ?? "")}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
