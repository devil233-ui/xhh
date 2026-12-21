export function buildScanCookie({ ltoken, ltuid, cookieToken }) {
  return `ltoken=${ltoken};ltuid=${ltuid};cookie_token=${cookieToken};account_id=${ltuid}`;
}

export function updateExistingStokenEntries(existing, { stuid, stoken, mid, ltoken }) {
  if (!existing || typeof existing !== "object") return 0;
  let updated = 0;
  for (const entry of Object.values(existing)) {
    if (!entry || typeof entry !== "object" || String(entry.stuid || "") !== String(stuid)) continue;
    entry.stoken = stoken;
    entry.ck_stoken = `stuid=${stuid};stoken=${stoken};mid=${mid};`;
    entry.mid = mid;
    entry.ltoken = ltoken;
    updated += 1;
  }
  return updated;
}
