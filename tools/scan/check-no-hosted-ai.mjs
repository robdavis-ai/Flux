#!/usr/bin/env node
// "No paid AI at runtime" and "Claude is never on the critical path" check.
// Fails if code, configuration or dependencies under the runtime folders reference
// a hosted AI SDK, endpoint or key format. James (a local, configurable endpoint)
// is the only AI Flux may call. Documentation (docs/, *.md) is not scanned.
import { listRepoFiles, readText, matchesAny, loadAllowList, report, lineOf, repoRoot } from './lib.mjs';

export const RULES = [
  { rule: 'anthropic', re: /anthropic|claude-(?:opus|sonnet|haiku|fable)|sk-ant-/gi },
  { rule: 'openai-hosted', re: /api\.openai\.com|["']openai["']|@openai\/|openai\.azure\.com|sk-proj-/gi },
  { rule: 'google-hosted', re: /generativelanguage\.googleapis\.com|@google\/generative-ai|@google\/genai/gi },
  { rule: 'other-hosted', re: /api\.mistral\.ai|api\.cohere\.(?:ai|com)|api\.groq\.com|bedrock-runtime/gi },
];

const RUNTIME_GLOBS = ['apps/**', 'packages/**', 'spikes/**', 'db/**', 'package.json', '.devcontainer/**', '.github/workflows/**'];

export function scanText(file, text) {
  const findings = [];
  for (const { rule, re } of RULES) {
    for (const m of text.matchAll(re)) findings.push({ file, line: lineOf(text, m.index), rule, match: m[0] });
  }
  return findings;
}

function main() {
  const allow = loadAllowList();
  const skip = allow.skipFiles.map((e) => e.glob).filter((g) => !g.endsWith('package-lock.json'));
  const findings = [];
  for (const file of listRepoFiles()) {
    if (!matchesAny(file, RUNTIME_GLOBS) || matchesAny(file, skip) || file.endsWith('.md')) continue;
    const text = readText(repoRoot, file);
    if (text !== null) findings.push(...scanText(file, text));
  }
  process.exitCode = report('Hosted AI scan', findings);
}

if (import.meta.url === `file://${process.argv[1]}`) main();
