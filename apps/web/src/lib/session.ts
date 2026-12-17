import "server-only";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { canOpen, homePage, type PageHref } from "./roles";
import { openSession, type Session } from "./sso";

export type { Session };
export const SESSION_COOKIE = "insight_session";

/**
 * The signed-in user's session from the cookie set by /sso. Outside production, INSIGHT_DEV_TENANT gives a local
 * session without SSO (all companies); the production image ignores it.
 */
export async function getSession(): Promise<Session | null> {
  // Session expiry reads the clock: render at request time, never in a (partial) prerender.
  await connection();
  const value = (await cookies()).get(SESSION_COOKIE)?.value;
  const session = openSession(value, process.env.INSIGHT_SESSION_SECRET ?? "", Date.now() / 1000);
  if (session) return session;
  const dev = process.env.INSIGHT_DEV_TENANT ?? "";
  if (process.env.NODE_ENV !== "production" && /^[a-z][a-z0-9]{1,29}$/.test(dev)) {
    return { tenant: dev, sub: 0, name: "dev", cids: [], exp: 0 };
  }
  return null;
}

/** Session for a dashboard page: no session → /login, page outside the user's roles → their home page. */
export async function requirePage(href: PageHref): Promise<Session> {
  const session = await getSession();
  if (!session) redirect("/login");
  if (!canOpen(session.roles, href)) redirect(homePage(session.roles));
  return session;
}
