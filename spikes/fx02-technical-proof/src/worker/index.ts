// Worker process. Runs on the machine that hosts James and only makes outbound calls.
import { assertPortAllowed, int, loadAuthConfig, optional, required } from '../shared/config.ts';
import { runOnce } from './worker.ts';
import { createTokenProvider } from './token.ts';

const james = {
  baseUrl: required('FLUX_AI_BASE_URL'),
  model: required('FLUX_AI_MODEL'),
  contextTokens: int('FLUX_AI_CONTEXT_TOKENS', 16384),
  timeoutMs: int('FLUX_AI_TIMEOUT_MS', 600_000),
};
// Guard against pointing the worker at another local AI service by mistake.
const aiPort = Number(new URL(james.baseUrl).port || 80);
const forbidden = (process.env.FLUX_AI_FORBIDDEN_PORTS ?? '').split(',').map((s) => Number(s.trim())).filter(Boolean);
if (forbidden.includes(aiPort)) throw new Error(`FLUX_AI_BASE_URL uses port ${aiPort}, listed in FLUX_AI_FORBIDDEN_PORTS.`);

const apiBaseUrl = required('FLUX_WORKER_API_BASE_URL');
assertPortAllowed(Number(new URL(apiBaseUrl).port || 443), 'FLUX_WORKER_API_BASE_URL');
const pollMs = int('FLUX_WORKER_POLL_MS', 5000);
const once = process.argv.includes('--once');

const log = (msg: string, extra: Record<string, unknown> = {}) => console.log(JSON.stringify({ at: new Date().toISOString(), msg, ...extra }));
const deps = {
  apiBaseUrl,
  getToken: createTokenProvider(loadAuthConfig()),
  james,
  chunking: {
    promptReserveTokens: int('FLUX_AI_PROMPT_RESERVE_TOKENS', 1500),
    outputReserveTokens: int('FLUX_AI_OUTPUT_RESERVE_TOKENS', 3000),
    overlapSegments: int('FLUX_AI_CHUNK_OVERLAP_SEGMENTS', 2),
  },
  log,
};

log('worker started', { api: apiBaseUrl, james: james.baseUrl, model: james.model, pollMs, workerName: optional('FLUX_WORKER_NAME', 'flux-worker') });
let lastState = '';
for (;;) {
  let outcome: string;
  try {
    outcome = await runOnce(deps);
  } catch (e) {
    outcome = 'error';
    log('worker error', { reason: (e as Error).message });
  }
  if (outcome !== lastState && (outcome === 'james_unavailable' || outcome === 'idle')) {
    log(outcome === 'idle' ? 'no queued jobs' : 'James unavailable; jobs stay queued');
  }
  lastState = outcome;
  if (once) break;
  // Go straight on to the next job when there may be more work.
  if (outcome !== 'done' && outcome !== 'handed_back') await new Promise((r) => setTimeout(r, pollMs));
}
