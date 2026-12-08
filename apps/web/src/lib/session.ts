import "server-only";
import { connection } from "next/server";

export type Session = { tenant: string };

/**
 * The signed-in user's session. SSO from Odoo (PROGRESS Next 4) will read a signed cookie here. Until then only
 * INSIGHT_DEV_TENANT (local development, never set on the VPS) yields a session; otherwise every page goes to /login.
 */
export async function getSession(): Promise<Session | null> {
  await connection(); // per request, never baked in at build time
  const tenant = process.env.INSIGHT_DEV_TENANT ?? "";
  return /^[a-z][a-z0-9]{1,29}$/.test(tenant) ? { tenant } : null;
}
