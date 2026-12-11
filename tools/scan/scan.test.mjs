import { test } from 'node:test';
import assert from 'node:assert/strict';
import { scanText as scanIds } from './check-identifiers.mjs';
import { scanText as scanAi } from './check-no-hosted-ai.mjs';
import { loadAllowList } from './lib.mjs';

const allow = loadAllowList();
const rules = (fs) => fs.map((f) => f.rule);

test('flags a tenant GUID in source', () => {
  assert.deepEqual(rules(scanIds('apps/api/src/x.ts', 'const tid = "1b2c3d4e-1111-2222-3333-444455556666";', allow)), ['guid']);
});

test('allows SPFx product IDs in SPFx manifests', () => {
  assert.deepEqual(scanIds('apps/spfx/config/package-solution.json', '"id": "1b2c3d4e-1111-2222-3333-444455556666"', allow), []);
});

test('flags real email addresses but not example.com', () => {
  assert.deepEqual(rules(scanIds('a.ts', 'x@someclient.co.uk and ana@example.com', allow)), ['email']);
});

test('flags tenant SharePoint hosts but not contoso', () => {
  assert.deepEqual(rules(scanIds('a.ts', 'https://acme.sharepoint.com/sites/x https://contoso.sharepoint.com', allow)), ['tenant-host']);
});

test('flags deny-listed terms', () => {
  assert.deepEqual(rules(scanIds('a.ts', 'site for AcmeCorp', allow, ['acmecorp'])), ['denylist']);
});

test('flags hosted AI SDKs and endpoints', () => {
  assert.deepEqual(rules(scanAi('package.json', '"@anthropic-ai/sdk": "1.0.0"')), ['anthropic']);
  assert.deepEqual(rules(scanAi('a.ts', 'fetch("https://api.openai.com/v1/chat")')), ['openai-hosted']);
});

test('allows a local Ollama endpoint', () => {
  assert.deepEqual(scanAi('a.ts', 'const url = process.env.FLUX_AI_BASE_URL; // e.g. http://127.0.0.1:11535'), []);
});
