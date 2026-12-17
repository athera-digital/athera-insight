// Shaping query rows for charts (pure).

/** Daily points with the missing days between the first and last one filled with 0 (a line must not skip gaps). */
export function fillDays(rows: [string, number][]): [string, number][] {
  if (rows.length === 0) return [];
  const byDay = new Map(rows.map(([d, v]) => [d.slice(0, 10), v]));
  const out: [string, number][] = [];
  const end = new Date(`${rows[rows.length - 1][0].slice(0, 10)}T00:00:00Z`);
  for (let d = new Date(`${rows[0][0].slice(0, 10)}T00:00:00Z`); d <= end; d.setUTCDate(d.getUTCDate() + 1)) {
    const key = d.toISOString().slice(0, 10);
    out.push([key, byDay.get(key) ?? 0]);
  }
  return out;
}

/** The n largest entries (input sorted descending); the rest folds into "Lainnya" (never a generated extra hue). */
export function topN(rows: [string, number][], n: number): [string, number][] {
  if (rows.length <= n) return rows;
  const rest = rows.slice(n - 1).reduce((s, [, v]) => s + v, 0);
  return [...rows.slice(0, n - 1), ["Lainnya", rest]];
}

export const AGING_BUCKETS = ["current", "1-30", "31-60", "61-90", "90+"] as const;
export const AGING_LABELS: Record<(typeof AGING_BUCKETS)[number], string> = {
  current: "Belum jatuh tempo",
  "1-30": "1–30 hari",
  "31-60": "31–60 hari",
  "61-90": "61–90 hari",
  "90+": "> 90 hari",
};

/** Balance at the end of each day: opening + running sum of daily movements (input from fillDays). */
export function runningBalance(opening: number, days: [string, number][]): [string, number][] {
  const out: [string, number][] = [];
  let balance = opening;
  for (const [day, net] of days) {
    balance += net;
    out.push([day, balance]);
  }
  return out;
}
