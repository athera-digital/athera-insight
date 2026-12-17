import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { test } from "node:test";
import { openSession, sealSession, ssoKey, verifyToken } from "./sso.ts";

const KEY = "0123456789abcdef".repeat(4);
// Same vector as athera-odoo-shared athera_insight/tests/test_athera_insight.py: change both or neither.
const VECTOR =
  "ait1.eyJhdWQiOiJhdGhlcmEtaW5zaWdodCIsImNpZHMiOlsxLDJdLCJleHAiOjE3NjUwMDAwNjAsImlhdCI6MTc2NTAwMDAwMCwiaXNzIjoib2Rv" +
  "byIsImp0aSI6IjAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwIiwibmFtZSI6IkJ1ZGkgU2FudG9zb1x1MDBlOSIsInN1YiI6NywidGVu" +
  "YW50IjoiZGVtbyIsInYiOjF9.p4xd4Lpu7WQOwB_KZPm_RF8CYinkUBazEUQsWbo4N9c";
// Same token with roles ["sales", "finance", "sales"] (athera_insight 20.0.1.1.0, VECTOR_ROLES there).
const VECTOR_ROLES =
  "ait1.eyJhdWQiOiJhdGhlcmEtaW5zaWdodCIsImNpZHMiOlsxLDJdLCJleHAiOjE3NjUwMDAwNjAsImlhdCI6MTc2NTAwMDAwMCwiaXNzIjoib2Rv" +
  "byIsImp0aSI6IjAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwIiwibmFtZSI6IkJ1ZGkgU2FudG9zb1x1MDBlOSIsInJvbGVzIjpbImZp" +
  "bmFuY2UiLCJzYWxlcyJdLCJzdWIiOjcsInRlbmFudCI6ImRlbW8iLCJ2IjoxfQ.5p1wLi8hvy3Bk5px0k5Gn7WChfWJtYHyxWkYvHGinMo";
const NOW = 1765000010;
const keyFor = (t: string) => (t === "demo" ? KEY : null);
const fresh = () => false;

test("accepts the Odoo vector", () => {
  assert.deepEqual(verifyToken(VECTOR, keyFor, NOW, fresh), {
    tenant: "demo",
    sub: 7,
    name: "Budi Santosoé",
    cids: [1, 2],
    exp: 1765000060,
    jti: "0".repeat(32),
  });
});

test("accepts the Odoo vector with roles", () => {
  const claims = verifyToken(VECTOR_ROLES, keyFor, NOW, fresh);
  assert.ok(!("error" in claims));
  assert.deepEqual(claims.roles, ["finance", "sales"]);
});

test("refuses unknown or duplicated roles even when signed", () => {
  const [p, body] = VECTOR_ROLES.split(".");
  for (const bad of ['["root"]', '["sales","sales"]', '"sales"']) {
    const forged = Buffer.from(
      Buffer.from(body, "base64url").toString().replace('["finance","sales"]', bad),
    ).toString("base64url");
    const sig = createHmac("sha256", KEY).update(`${p}.${forged}`).digest("base64url");
    assert.deepEqual(verifyToken(`${p}.${forged}.${sig}`, keyFor, NOW, fresh), { error: "claims" }, bad);
  }
});

test("refuses expired, replayed, unknown-tenant and tampered tokens", () => {
  assert.deepEqual(verifyToken(VECTOR, keyFor, 1765000061, fresh), { error: "expired" });
  assert.deepEqual(verifyToken(VECTOR, keyFor, NOW, () => true), { error: "replay" });
  assert.deepEqual(verifyToken(VECTOR, () => null, NOW, fresh), { error: "tenant" });
  assert.deepEqual(verifyToken(VECTOR, () => "f".repeat(64), NOW, fresh), { error: "signature" });
  const [p, body, sig] = VECTOR.split(".");
  const forged = Buffer.from(Buffer.from(body, "base64url").toString().replace('"sub":7', '"sub":1')).toString("base64url");
  assert.deepEqual(verifyToken(`${p}.${forged}.${sig}`, keyFor, NOW, fresh), { error: "signature" });
  assert.deepEqual(verifyToken("eit1.x.y", keyFor, NOW, fresh), { error: "format" });
});

test("ssoKey reads INSIGHT_SSO_KEY_<SLUG> and rejects short keys", () => {
  assert.equal(ssoKey({ INSIGHT_SSO_KEY_DEMO: ` ${KEY}\n` }, "demo"), KEY);
  assert.equal(ssoKey({ INSIGHT_SSO_KEY_DEMO: "abc" }, "demo"), null);
  assert.equal(ssoKey({ INSIGHT_SSO_KEY_DEMO: KEY }, "../demo"), null);
});

test("session cookie round trip, tamper and expiry", () => {
  const secret = "s".repeat(32);
  const s = { tenant: "demo", sub: 7, name: "Budi", cids: [1], exp: NOW + 100 };
  const sealed = sealSession(s, secret);
  assert.deepEqual(openSession(sealed, secret, NOW), s);
  assert.equal(openSession(sealed, "t".repeat(32), NOW), null);
  assert.equal(openSession(sealed, secret, NOW + 101), null);
  const [body, sig] = sealed.split(".");
  const other = Buffer.from(Buffer.from(body, "base64url").toString().replace('"demo"', '"acme"')).toString("base64url");
  assert.equal(openSession(`${other}.${sig}`, secret, NOW), null);
  assert.equal(openSession(sealed, "short", NOW), null);
  const withRoles = { ...s, roles: ["finance" as const] };
  assert.deepEqual(openSession(sealSession(withRoles, secret), secret, NOW), withRoles);
  const badRoles = sealSession({ ...s, roles: ["root"] } as unknown as typeof withRoles, secret);
  assert.equal(openSession(badRoles, secret, NOW), null);
});
