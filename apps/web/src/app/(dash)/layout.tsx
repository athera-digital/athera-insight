import Link from "next/link";
import { Suspense } from "react";
import { Nav } from "@/components/Nav";
import { query } from "@/lib/clickhouse";
import { allowedPages } from "@/lib/roles";
import { getSession, tenantVerticals } from "@/lib/session";

async function Freshness() {
  const session = await getSession();
  if (!session) return null;
  const [row] = await query<{ last_ok: string }>("freshness", session).catch(() => []);
  if (!row?.last_ok || row.last_ok.startsWith("1970")) return <span className="muted small">Data belum dimuat</span>;
  const at = new Date(`${row.last_ok.replace(" ", "T")}Z`);
  const text = new Intl.DateTimeFormat("id-ID", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Jakarta" });
  return <span className="muted small">Data per {text.format(at)} WIB</span>;
}

async function NavLinks() {
  const session = await getSession();
  if (!session) return null;
  const pages = allowedPages(session.roles, await tenantVerticals(session));
  return <Nav links={pages.map(({ href, label, group }) => ({ href, label, group }))} />;
}

export default function DashLayout({ children }: LayoutProps<"/">) {
  return (
    <>
      <header className="topbar">
        <Link href="/" className="brand">
          {/* eslint-disable-next-line @next/next/no-img-element -- static WebP already sized */}
          <img src="/brand/athera-mark-192.webp" alt="" width={192} height={116} />
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/brand/athera-wordmark-480.webp" alt="ATHERA" width={480} height={52} />
          <span className="muted">Insight</span>
        </Link>
        <Suspense fallback={<nav />}>
          <NavLinks />
        </Suspense>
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
