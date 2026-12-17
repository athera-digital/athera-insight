import { type NextRequest, NextResponse } from "next/server";
import { homePage } from "@/lib/roles";
import { SESSION_COOKIE } from "@/lib/session";
import { SESSION_TTL, sealSession, ssoKey, verifyToken } from "@/lib/sso";

// Relative Location: behind Traefik the standalone server's own URL (0.0.0.0:3000) is not the public host.
function redirect(path: string) {
  return new NextResponse(null, { status: 303, headers: { Location: path } });
}

// One-use tokens: jti -> exp. One replica, so process memory is enough; entries leave after their token expired.
const used = new Map<string, number>();

export async function POST(req: NextRequest) {
  const secret = process.env.INSIGHT_SESSION_SECRET ?? "";
  const now = Math.floor(Date.now() / 1000);
  if (secret.length < 32) {
    console.error(JSON.stringify({ event: "sso", result: "error", reason: "no_session_secret" }));
    return redirect("/login?error=sso");
  }
  for (const [jti, exp] of used) if (exp < now) used.delete(jti);

  const form = await req.formData().catch(() => null);
  const token = String(form?.get("token") ?? "");
  const claims = verifyToken(token, (t) => ssoKey(process.env, t), now, (jti) => used.has(jti));
  if ("error" in claims) {
    console.warn(JSON.stringify({ event: "sso", result: "refused", reason: claims.error }));
    return redirect("/login?error=sso");
  }
  used.set(claims.jti, claims.exp);

  const { tenant, sub, name, cids, roles } = claims;
  const res = redirect(homePage(roles));
  const session = { tenant, sub, name, cids, exp: now + SESSION_TTL, ...(roles && { roles }) };
  res.cookies.set(SESSION_COOKIE, sealSession(session, secret), {
    httpOnly: true,
    secure: req.headers.get("x-forwarded-proto") === "https" || req.nextUrl.protocol === "https:",
    sameSite: "lax",
    path: "/",
    maxAge: SESSION_TTL,
  });
  console.info(JSON.stringify({ event: "sso", result: "ok", tenant, sub, roles }));
  return res;
}
