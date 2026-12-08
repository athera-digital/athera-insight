// Number formatting for Indonesian readers (thousands ".", decimals ",").

const full = new Intl.NumberFormat("id-ID", { maximumFractionDigits: 0 });
const compact = new Intl.NumberFormat("id-ID", { notation: "compact", maximumFractionDigits: 1 });

export function num(v: unknown): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

/** 1.234.567 */
export function fmtFull(v: unknown): string {
  return full.format(num(v));
}

/** 1,2 jt / 3,4 M (compact, for tiles and axes) */
export function fmtCompact(v: unknown): string {
  return compact.format(num(v));
}

export function fmtDate(v: unknown): string {
  if (!v) return "";
  const [y, m, d] = String(v).slice(0, 10).split("-");
  return `${d}/${m}/${y}`;
}
