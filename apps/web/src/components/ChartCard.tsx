import type { ReactNode } from "react";
import { EChart, type ChartSpec } from "./EChart";

/** A chart with its title and a table view (every value stays reachable without hover or color). */
export function ChartCard({
  title,
  subtitle,
  spec,
  table,
  height,
}: {
  title: string;
  subtitle?: string;
  spec: ChartSpec | null;
  table: ReactNode;
  height?: number;
}) {
  return (
    <section className="card">
      <h2>{title}</h2>
      {subtitle && <p className="muted">{subtitle}</p>}
      {spec ? <EChart spec={spec} label={title} height={height} /> : <p className="muted">Belum ada data untuk filter ini.</p>}
      {spec && (
        <details>
          <summary>Lihat tabel</summary>
          {table}
        </details>
      )}
    </section>
  );
}

export function StatTile({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="card tile">
      <div className="muted">{label}</div>
      <div className="tile-value">{value}</div>
      {note && <div className="muted small">{note}</div>}
    </div>
  );
}
