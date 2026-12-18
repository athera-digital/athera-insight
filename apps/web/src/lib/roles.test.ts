import assert from "node:assert/strict";
import { test } from "node:test";
import { allowedPages, canOpen, homePage, toVerticals, validRoles } from "./roles.ts";

const hrefs = (roles: Parameters<typeof allowedPages>[0]) => allowedPages(roles).map((p) => p.href);

test("pages follow roles", () => {
  assert.deepEqual(hrefs(["sales"]), ["/sales", "/pos"]);
  assert.deepEqual(hrefs(["inventory"]), ["/stock"]);
  assert.deepEqual(hrefs(["purchase"]), ["/purchase"]);
  assert.deepEqual(hrefs(["hr"]), ["/hr"]);
  assert.deepEqual(hrefs(["finance"]), ["/cash", "/receivables", "/pnl", "/tax"]);
  const all = ["/sales", "/pos", "/cash", "/receivables", "/pnl", "/tax", "/purchase", "/hr", "/stock"];
  assert.deepEqual(hrefs(["admin"]), all);
  assert.deepEqual(hrefs(undefined), all);
  assert.deepEqual(hrefs([]), []);
  assert.equal(canOpen(["sales"], "/pnl"), false);
  assert.equal(canOpen(["sales"], "/sales"), true);
});

test("vertical pages only for tenants with the module", () => {
  assert.equal(canOpen(["finance"], "/fnb"), false);
  assert.equal(canOpen(["finance"], "/fnb", ["fnb"]), true);
  assert.equal(canOpen(["sales"], "/fnb", ["fnb"]), false);
  assert.equal(canOpen(["admin"], "/fnb"), false);
  assert.deepEqual(allowedPages(undefined, ["fnb"]).at(-1)?.href, "/fnb");
  assert.equal(canOpen(["finance"], "/retail", ["fnb"]), false);
  assert.equal(canOpen(["finance"], "/retail", ["retail"]), true);
  assert.equal(canOpen(["finance"], "/3pl", ["retail"]), false);
  assert.equal(canOpen(["finance"], "/3pl", ["3pl"]), true);
  assert.equal(canOpen(["inventory"], "/3pl", ["3pl"]), false);
  assert.equal(canOpen(["purchase"], "/purchase"), true);
  assert.equal(canOpen(["inventory"], "/purchase"), false);
  assert.equal(canOpen(["hr"], "/hr"), true);
  assert.equal(canOpen(["finance"], "/hr"), false);
  assert.equal(canOpen(["sales"], "/laundry", ["laundry"]), true);
  assert.equal(canOpen(["sales"], "/laundry", ["3pl"]), false);
  assert.equal(canOpen(["finance"], "/laundry", ["laundry"]), false);
  assert.deepEqual(toVerticals([{ vertical: "laundry" }, { vertical: "3pl" }, { vertical: "retail" }, { vertical: "fnb" }, { vertical: "other" }]), ["fnb", "retail", "3pl", "laundry"]);
});

test("home page is the first allowed page, else the no-access page", () => {
  assert.equal(homePage(["finance"]), "/cash");
  assert.equal(homePage(["inventory"]), "/stock");
  assert.equal(homePage(["hr"]), "/hr");
  assert.equal(homePage([]), "/tanpa-akses");
  assert.equal(homePage(undefined), "/sales");
});

test("validRoles", () => {
  assert.equal(validRoles(["finance", "sales"]), true);
  assert.equal(validRoles([]), true);
  assert.equal(validRoles(["root"]), false);
  assert.equal(validRoles(["sales", "sales"]), false);
  assert.equal(validRoles("sales"), false);
});
