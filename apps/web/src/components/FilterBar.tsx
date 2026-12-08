import { RANGES, type Filters } from "@/lib/filters";

/** One row above the charts; a plain GET form, so it works without client JavaScript. */
export function FilterBar({
  filters,
  companies,
  controls,
}: {
  filters: Filters;
  companies: { company_id: number; name: string }[];
  controls: ("range" | "side")[];
}) {
  return (
    <form className="filters" method="get">
      {controls.includes("range") && (
        <label>
          Periode
          <select name="range" defaultValue={filters.range}>
            {Object.entries(RANGES).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </label>
      )}
      {controls.includes("side") && (
        <label>
          Jenis
          <select name="side" defaultValue={filters.side}>
            <option value="receivable">Piutang (pelanggan)</option>
            <option value="payable">Utang (pemasok)</option>
          </select>
        </label>
      )}
      {companies.length > 1 && (
        <label>
          Perusahaan
          <select name="company" defaultValue={String(filters.company)}>
            <option value="0">Semua</option>
            {companies.map((c) => (
              <option key={c.company_id} value={c.company_id}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
      )}
      <button type="submit">Terapkan</button>
      {controls.includes("range") && (
        <span className="muted small">
          {filters.from === "2000-01-01" ? "" : `${filters.from} s.d. `}
          {filters.to}
        </span>
      )}
    </form>
  );
}
