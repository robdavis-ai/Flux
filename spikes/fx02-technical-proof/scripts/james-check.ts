// Sends a synthetic Kestrel transcript straight to the configured James endpoint and prints
// what comes back, with timings. Use it to check James before running the full proof.
// Usage: npm run james:check -- [--file ../../data/kestrel/kes-m03-injection.txt] [--date 2026-12-04]
import { readFileSync } from 'node:fs';
import { int, required } from '../src/shared/config.ts';
import { chunkSegments } from '../src/shared/chunking.ts';
import { parsePlainTranscript } from '../src/shared/transcript.ts';
import { draftChunk, jamesHealthy } from '../src/worker/jamesClient.ts';
import { mergeProposals } from '../src/worker/worker.ts';
import { validateDraftResult, CONTRACT } from '../src/shared/jamesContract.ts';
import { arg } from './args.ts';

const file = arg('file') ?? new URL('../../../data/kestrel/kes-m01-progress-meeting.txt', import.meta.url).pathname;
const today = arg('date') ?? '2026-12-02';
const james = { baseUrl: required('FLUX_AI_BASE_URL'), model: required('FLUX_AI_MODEL'), contextTokens: int('FLUX_AI_CONTEXT_TOKENS', 16384), timeoutMs: int('FLUX_AI_TIMEOUT_MS', 600_000) };
const members = ['Ana Pereira', 'Tom Okafor', 'Priya Raman', 'Ben Hollis', 'Grace Mensah'];

console.log(`James at ${james.baseUrl}, model ${james.model}`);
if (!(await jamesHealthy(james))) {
  console.error('James is not reachable. Is Ollama running on that address?');
  process.exit(1);
}
const segments = parsePlainTranscript(readFileSync(file, 'utf8'));
const chunks = chunkSegments(segments, { contextTokens: james.contextTokens, promptReserveTokens: 1500, outputReserveTokens: 3000, overlapSegments: 2 });
const all = [];
for (const [i, c] of chunks.entries()) {
  const t = Date.now();
  all.push(...(await draftChunk(james, { contract: CONTRACT, jobId: 'check', projectContext: { projectCode: 'KES', members, today }, transcriptVersionId: 'tv_check', segments: c, want: ['action'], chunkIndex: i, chunkCount: chunks.length })));
  console.log(`chunk ${i + 1}/${chunks.length}: ${c.length} segments in ${((Date.now() - t) / 1000).toFixed(1)}s`);
}
const result = { contract: CONTRACT, jobId: 'check', transcriptVersionId: 'tv_check', model: { name: james.model, server: 'ollama' }, proposals: mergeProposals(all) };
const v = validateDraftResult(result, { jobId: 'check', transcriptVersionId: 'tv_check', segments, members });
if (!v.ok) {
  console.error('Result failed validation:', v.reason);
  process.exit(1);
}
console.log(`\n${v.proposals.length} proposal(s) kept, ${v.dropped} dropped (excerpt not found in cited segment):`);
for (const p of v.proposals) console.log(`- ${p.fields.action} | owner: ${p.fields.owner || '-'} | due: ${p.fields.due ?? '-'} | flags: ${p.flags.join(',') || '-'} | ${p.evidence[0]?.segmentId}`);
