import test from "node:test";
import assert from "node:assert/strict";
import { buildScanCookie, updateExistingStokenEntries } from "../utils/scanLoginFallback.js";

test("scan cookie includes account_id for role lookup", () => {
  assert.equal(
    buildScanCookie({ ltoken: "lt", ltuid: "123", cookieToken: "ct" }),
    "ltoken=lt;ltuid=123;cookie_token=ct;account_id=123"
  );
});

test("fallback refreshes only existing entries for the scanned account", () => {
  const records = {
    roleA: { stuid: "123", stoken: "old-a", region: "one" },
    roleB: { stuid: "123", stoken: "old-b", region: "two" },
    other: { stuid: "456", stoken: "keep", region: "three" },
  };
  const count = updateExistingStokenEntries(records, {
    stuid: "123", stoken: "new", mid: "mid", ltoken: "ltoken",
  });
  assert.equal(count, 2);
  assert.equal(records.roleA.stoken, "new");
  assert.equal(records.roleA.ck_stoken, "stuid=123;stoken=new;mid=mid;");
  assert.equal(records.roleA.region, "one");
  assert.equal(records.roleB.ltoken, "ltoken");
  assert.equal(records.other.stoken, "keep");
});

test("fallback does not create an unassociated role when no entry matches", () => {
  assert.equal(updateExistingStokenEntries({ role: { stuid: "456" } }, {
    stuid: "123", stoken: "new", mid: "mid", ltoken: "ltoken",
  }), 0);
});
