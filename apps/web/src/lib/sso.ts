// SSO token verification (Odoo addon athera_insight, athera-odoo-shared `token.py`) and the signed session cookie.
// Pure: no Next.js imports, so `node --test` covers it. Token format, must match token.py:
//   ait1.<payload_b64url>.<sig_b64url>, sig = HMAC-SHA256(ASCII hex key, "ait1." + payload_b64url)
import { createHmac, timingSafeEqual } from "node:crypto";
import { type Role, validRoles } from "./roles.ts";

export type Session = { tenant: string; sub: number; name: string; cids: number[]; exp: number; roles?: Role[] };

export const TOKEN_TTL = 60;
export const SESSION_TTL = 8 * 3600;
const SKEW = 30;
const TENANT = /^[a-z][a-z0-9]{1,29}$/;
const KEY = /^[0-9a-fA-F]{64,}$/;
const B64URL = /^[A-Za-z0-9_-]+$/;

function sign(key: string, input: string): Buffer {
  return createHmac("sha256", key).update(input, "ascii").digest();
}

function equalSig(expected: Buffer, given: string): boolean {
  if (!B64URL.test(given)) return false;
  const got = Buffer.from(given, "base64url");
  return got.length === expected.length && timingSafeEqual(got, expected);
}

function parseJson(b64: string): unknown {
  if (!B64URL.test(b64)) return null;
  try {
    return JSON.parse(Buffer.from(b64, "base64url").toString("utf8"));
  } catch {
    return null;
  }
}

function validCids(v: unknown): v is number[] {
  return Array.isArray(v) && v.length >= 1 && v.length <= 32 && v.every((c) => Number.isInteger(c) && c > 0 && c < 2 ** 32);
}

/** SSO key for a tenant: env INSIGHT_SSO_KEY_<SLUG>, hex, >= 64 characters. */
export function ssoKey(env: Record<string, string | undefined>, tenant: string): string | null {
  if (!TENANT.test(tenant)) return null;
  const key = (env[`INSIGHT_SSO_KEY_${tenant.toUpperCase()}`] ?? "").trim();
  return KEY.test(key) ? key : null;
}

export type TokenClaims = {
  tenant: string;
  sub: number;
  name: string;
  cids: number[];
  exp: number;
  jti: string;
  roles?: Role[];
};

/**
 * Verifies an Odoo SSO token. `keyFor` maps a tenant to its key (null = unknown tenant); `seen` reports a jti that
 * was already used. Returns the claims or the reason it was refused (logged, never shown to the user).
 */
export function verifyToken(
  token: string,
  keyFor: (tenant: string) => string | null,
  now: number,
  seen: (jti: string) => boolean,
): TokenClaims | { error: string } {
  const parts = token.split(".");
  if (parts.length !== 3 || parts[0] !== "ait1" || token.length > 4000) return { error: "format" };
  const c = parseJson(parts[1]) as Record<string, unknown> | null;
  if (!c || typeof c !== "object") return { error: "payload" };
  const tenant = typeof c.tenant === "string" ? c.tenant : "";
  const key = keyFor(tenant);
  if (!key) return { error: "tenant" };
  if (!equalSig(sign(key, `ait1.${parts[1]}`), parts[2])) return { error: "signature" };
  if (c.v !== 1 || c.aud !== "athera-insight" || c.iss !== "odoo") return { error: "claims" };
  const { iat, exp, sub, jti, name, cids, roles } = c;
  if (typeof iat !== "number" || typeof exp !== "number" || exp - iat !== TOKEN_TTL) return { error: "lifetime" };
  if (iat > now + SKEW || exp < now) return { error: "expired" };
  if (!Number.isInteger(sub) || (sub as number) <= 0 || typeof name !== "string" || !validCids(cids)) {
    return { error: "claims" };
  }
  if (typeof jti !== "string" || !/^[0-9a-f]{32}$/.test(jti)) return { error: "claims" };
  if (roles !== undefined && !validRoles(roles)) return { error: "claims" };
  if (seen(jti)) return { error: "replay" };
  const claims: TokenClaims = { tenant, sub: sub as number, name: name.slice(0, 64), cids, exp, jti };
  if (roles !== undefined) claims.roles = roles;
  return claims;
}

/** Session cookie value: base64url(JSON).base64url(HMAC-SHA256(secret)). */
export function sealSession(session: Session, secret: string): string {
  const body = Buffer.from(JSON.stringify(session), "utf8").toString("base64url");
  return `${body}.${sign(secret, body).toString("base64url")}`;
}

export function openSession(value: string | undefined, secret: string, now: number): Session | null {
  if (!value || secret.length < 32) return null;
  const [body, sig, extra] = value.split(".");
  if (!body || !sig || extra !== undefined || !equalSig(sign(secret, body), sig)) return null;
  const s = parseJson(body) as Session | null;
  if (!s || !TENANT.test(s.tenant) || !validCids(s.cids) || typeof s.exp !== "number" || s.exp < now) return null;
  if (s.roles !== undefined && !validRoles(s.roles)) return null;
  return s;
}
