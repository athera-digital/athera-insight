// Dashboard filters from the URL (date range, company, side). Never the tenant: that comes from the session only.

export const RANGES = {
  "30d": "30 hari",
  "90d": "90 hari",
  mtd: "Bulan ini",
  ytd: "Tahun ini",
  "12m": "12 bulan",
  all: "Semua",
} as const;
export type Range = keyof typeof RANGES;

export type Filters = { range: Range; from: string; to: string; company: number; side: "receivable" | "payable" };

type Params = Record<string, string | string[] | undefined>;

function one(v: string | string[] | undefined): string {
  return Array.isArray(v) ? (v[0] ?? "") : (v ?? "");
}

/** Today's date (YYYY-MM-DD) in Asia/Jakarta, the timezone of the mart's local dates. */
export function today(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jakarta" }).format(now);
}

function shift(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function rangeDates(range: Range, to: string): { from: string; to: string } {
  const [y, m] = to.split("-");
  switch (range) {
    case "30d":
      return { from: shift(to, -29), to };
    case "90d":
      return { from: shift(to, -89), to };
    case "mtd":
      return { from: `${y}-${m}-01`, to };
    case "ytd":
      return { from: `${y}-01-01`, to };
    case "12m": {
      const d = new Date(Date.UTC(Number(y), Number(m) - 1 - 11, 1));
      return { from: d.toISOString().slice(0, 10), to };
    }
    case "all":
      return { from: "2000-01-01", to };
  }
}

export function parseFilters(params: Params, defaultRange: Range, now: Date = new Date()): Filters {
  const r = one(params.range);
  const range: Range = r in RANGES ? (r as Range) : defaultRange;
  const company = Number(one(params.company));
  return {
    range,
    ...rangeDates(range, today(now)),
    company: Number.isInteger(company) && company > 0 && company < 2 ** 32 ? company : 0,
    side: one(params.side) === "payable" ? "payable" : "receivable",
  };
}
