import { Suspense } from "react";
import { Nav } from "@/components/Nav";
import { query } from "@/lib/clickhouse";
import { getSession } from "@/lib/session";

async function Freshness() {
  const session = await getSession();
  if (!session) return null;
  const [row] = await query<{ last_ok: string }>("freshness", session).catch(() => []);
  if (!row?.last_ok || row.last_ok.startsWith("1970")) return <span className="muted small">Data belum dimuat</span>;
  const at = new Date(`${row.last_ok.replace(" ", "T")}Z`);
  const text = new Intl.DateTimeFormat("id-ID", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Jakarta" });
  return <span className="muted small">Data per {text.format(at)} WIB</span>;
}

export default function DashLayout({ children }: LayoutProps<"/">) {
  return (
    <>
      <header className="topbar">
        <strong>Athera Insight</strong>
        <Nav />
        <Suspense fallback={null}>
          <Freshness />
        </Suspense>
        <form method="post" action="/logout">
          <button type="submit">Keluar</button>
        </form>
      </header>
      <main>
        <Suspense fallback={<p className="muted">Memuat…</p>}>{children}</Suspense>
      </main>
    </>
  );
}
