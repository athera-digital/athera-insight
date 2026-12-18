// Dashboard roles from the Odoo SSO token (athera_insight `ROLES`): a user sees the pages of their roles only.
// Pure: no Next.js imports, so `node --test` covers it.

export const ROLES = ["admin", "finance", "hr", "inventory", "purchase", "sales"] as const;
export type Role = (typeof ROLES)[number];

// Industry modules (Athera verticals): a page with a `vertical` shows only for tenants where the Odoo module
// athera_<vertical> is installed (query `verticals`).
export const VERTICALS = ["fnb", "retail", "3pl", "laundry"] as const;
export type Vertical = (typeof VERTICALS)[number];

export const PAGES = [
  { href: "/sales", label: "Penjualan", role: "sales", group: "Penjualan" },
  { href: "/pos", label: "Penjualan POS", role: "sales", group: "Penjualan" },
  { href: "/cash", label: "Kas & bank", role: "finance", group: "Keuangan" },
  { href: "/receivables", label: "Piutang & utang", role: "finance", group: "Keuangan" },
  { href: "/pnl", label: "Laba rugi", role: "finance", group: "Keuangan" },
  { href: "/tax", label: "Pajak", role: "finance", group: "Keuangan" },
  { href: "/purchase", label: "Pembelian", role: "purchase", group: "Pembelian" },
  { href: "/hr", label: "Karyawan", role: "hr", group: "SDM" },
  { href: "/stock", label: "Stok", role: "inventory", group: "Operasional" },
  { href: "/fnb", label: "Food cost & PBJT", role: "finance", group: "Operasional", vertical: "fnb" },
  { href: "/retail", label: "PPN digunggung", role: "finance", group: "Operasional", vertical: "retail" },
  { href: "/3pl", label: "Tagihan 3PL", role: "finance", group: "Operasional", vertical: "3pl" },
  { href: "/laundry", label: "Tiket laundry", role: "sales", group: "Operasional", vertical: "laundry" },
] as const satisfies readonly { href: string; label: string; role: Role; group: string; vertical?: Vertical }[];

export type PageHref = (typeof PAGES)[number]["href"];

export function validRoles(v: unknown): v is Role[] {
  return (
    Array.isArray(v) &&
    v.length <= ROLES.length &&
    new Set(v).size === v.length &&
    v.every((r) => (ROLES as readonly unknown[]).includes(r))
  );
}

/**
 * Pages a session may open. `roles` undefined = token from an athera_insight older than 20.0.1.1.0: all pages
 * until every Odoo runs the new module (Phase 4 step 4.7). "admin" = all pages. Vertical pages need the tenant's
 * `verticals`.
 */
export function allowedPages(roles: readonly Role[] | undefined, verticals: readonly Vertical[] = []) {
  return PAGES.filter(
    (p) =>
      (!("vertical" in p) || verticals.includes(p.vertical)) &&
      (roles === undefined || roles.includes("admin") || roles.includes(p.role)),
  );
}

export function canOpen(roles: readonly Role[] | undefined, href: PageHref, verticals: readonly Vertical[] = []) {
  return allowedPages(roles, verticals).some((p) => p.href === href);
}

/** Where a signed-in user lands: their first page, or the no-access page. */
export function homePage(roles: readonly Role[] | undefined, verticals: readonly Vertical[] = []): string {
  return allowedPages(roles, verticals)[0]?.href ?? "/tanpa-akses";
}

export function toVerticals(rows: readonly { vertical: string }[]): Vertical[] {
  return VERTICALS.filter((v) => rows.some((r) => r.vertical === v));
}
