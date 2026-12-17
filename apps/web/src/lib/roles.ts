// Dashboard roles from the Odoo SSO token (athera_insight `ROLES`): a user sees the pages of their roles only.
// Pure: no Next.js imports, so `node --test` covers it.

export const ROLES = ["admin", "finance", "hr", "inventory", "purchase", "sales"] as const;
export type Role = (typeof ROLES)[number];

export const PAGES = [
  { href: "/sales", label: "Penjualan", role: "sales", group: "Penjualan" },
  { href: "/pos", label: "Penjualan POS", role: "sales", group: "Penjualan" },
  { href: "/cash", label: "Kas & bank", role: "finance", group: "Keuangan" },
  { href: "/receivables", label: "Piutang & utang", role: "finance", group: "Keuangan" },
  { href: "/pnl", label: "Laba rugi", role: "finance", group: "Keuangan" },
  { href: "/tax", label: "Pajak", role: "finance", group: "Keuangan" },
  { href: "/stock", label: "Stok", role: "inventory", group: "Operasional" },
] as const satisfies readonly { href: string; label: string; role: Role; group: string }[];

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
 * until every Odoo runs the new module (Phase 4 step 4.7). "admin" = all pages.
 */
export function allowedPages(roles: readonly Role[] | undefined) {
  if (roles === undefined || roles.includes("admin")) return [...PAGES];
  return PAGES.filter((p) => roles.includes(p.role));
}

export function canOpen(roles: readonly Role[] | undefined, href: PageHref): boolean {
  return allowedPages(roles).some((p) => p.href === href);
}

/** Where a signed-in user lands: their first page, or the no-access page. */
export function homePage(roles: readonly Role[] | undefined): string {
  return allowedPages(roles)[0]?.href ?? "/tanpa-akses";
}
