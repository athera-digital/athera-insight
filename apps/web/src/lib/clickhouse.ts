import "server-only";
import type { Filters } from "./filters";
import { QUERIES, type QueryName } from "./queries";
import type { Session } from "./session";

const TIMEOUT_MS = 30_000;

export class QueryError extends Error {
  constructor(public readonly ref: string) {
    super(`query failed (ref ${ref})`);
  }
}

/**
 * Runs a named catalog query over ClickHouse HTTP. Tenant and allowed companies always come from the session; filters supply the
 * rest. Errors are logged server-side with a reference; the UI only gets the reference.
 */
export async function query<T>(name: QueryName, session: Session, filters?: Partial<Filters>): Promise<T[]> {
  const params = new URLSearchParams({
    default_format: "JSON",
    param_tenant: session.tenant,
    param_cids: `[${session.cids.join(",")}]`,
  });
  for (const [k, v] of Object.entries(filters ?? {})) {
    if (k !== "range" && v !== undefined) params.set(`param_${k}`, String(v));
  }
  const host = process.env.CLICKHOUSE_HOST ?? "clickhouse";
  const port = process.env.CLICKHOUSE_PORT ?? "8123";
  const ref = Math.random().toString(36).slice(2, 10);
  try {
    const res = await fetch(`http://${host}:${port}/?${params}`, {
      method: "POST",
      headers: {
        "X-ClickHouse-User": process.env.CLICKHOUSE_USER ?? "default",
        "X-ClickHouse-Key": process.env.CLICKHOUSE_PASSWORD ?? "",
        "Content-Type": "text/plain; charset=utf-8",
      },
      body: QUERIES[name],
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: "no-store",
    });
    const text = await res.text();
    if (!res.ok) throw new Error(`HTTP ${res.status}: ${text.slice(0, 300)}`);
    return (JSON.parse(text) as { data: T[] }).data;
  } catch (err) {
    console.error(JSON.stringify({ event: "ch_query", query: name, ref, error: String(err) }));
    throw new QueryError(ref);
  }
}
