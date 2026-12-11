#!/usr/bin/env node
// Tenant-independence check (design pack: "CI fails the build if a tenant ID,
// domain or email address appears in source").
//
// Fails on:
//   - GUIDs (tenant IDs, client IDs, object IDs) outside allow-listed SPFx product-ID files
//   - email addresses, except documentation domains such as example.com
//   - SharePoint / onmicrosoft.com tenant host names, except contoso/example
//   - any extra terms in FLUX_SCAN_DENYLIST (comma separated), e.g. a tenant's short name.
//     Set it as a GitHub repository variable so the term itself never sits in the repo.
import { listRepoFiles, readText, matchesAny, loadAllowList, report, lineOf, repoRoot } from './lib.mjs';

export function scanText(file, text, allow, denyTerms = []) {
  const findings = [];
  const guidFileGlobs = allow.guidFiles.map((e) => e.glob);
  const guidValues = new Set(allow.guidValues.map((e) => e.value.toLowerCase()));
  const add = (rule, m) => findings.push({ file, line: lineOf(text, m.index), rule, match: m[0] });

  if (!matchesAny(file, guidFileGlobs)) {
    for (const m of text.matchAll(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi)) {
      if (!guidValues.has(m[0].toLowerCase())) add('guid', m);
    }
  }
  for (const m of text.matchAll(/\b[A-Za-z0-9._%+-]+@([A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,})\b/g)) {
    const domain = m[1].toLowerCase();
    if (!allow.emailDomains.some((d) => domain === d || domain.endsWith('.' + d))) add('email', m);
  }
  for (const m of text.matchAll(/\b[a-z0-9-]+(?:-admin|-my)?\.(?:sharepoint\.com|onmicrosoft\.com)\b/gi)) {
    if (!allow.tenantHosts.includes(m[0].toLowerCase())) add('tenant-host', m);
  }
  for (const term of denyTerms) {
    const re = new RegExp(term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi');
    for (const m of text.matchAll(re)) add('denylist', m);
  }
  return findings;
}

function main() {
  const allow = loadAllowList();
  const skip = allow.skipFiles.map((e) => e.glob);
  const denyTerms = (process.env.FLUX_SCAN_DENYLIST ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const findings = [];
  for (const file of listRepoFiles()) {
    if (matchesAny(file, skip)) continue;
    const text = readText(repoRoot, file);
    if (text === null) {
      // Binary file: only the file name can leak an identifier.
      if (!matchesAny(file, allow.guidFiles.map((e) => e.glob))) findings.push(...scanText(file, file, allow, denyTerms));
      continue;
    }
    findings.push(...scanText(file, text, allow, denyTerms));
  }
  process.exitCode = report('Identifier scan', findings);
}

if (import.meta.url === `file://${process.argv[1]}`) main();
