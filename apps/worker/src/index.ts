// Worker process: npm run worker (or npm run worker -- --once). Runs on the James machine.
import { loadWorkerConfig } from './config.ts';
import { createTokenProvider } from './token.ts';
import { runOnce, type RunOnceOutcome } from './worker.ts';

const cfg = loadWorkerConfig();
const once = process.argv.includes('--once');
const log = (msg: string, extra: Record<string, unknown> = {}) => console.log(JSON.stringify({ at: new Date().toISOString(), msg, ...extra }));
const deps = { apiBaseUrl: cfg.apiBaseUrl, getToken: createTokenProvider(cfg.auth), james: cfg.ai, log };

log('worker started', { api: cfg.apiBaseUrl, james: cfg.ai.baseUrl, model: cfg.ai.model, authMode: cfg.auth.mode, once });
let last: RunOnceOutcome | 'error' | undefined;
for (;;) {
  let outcome: RunOnceOutcome | 'error';
  try {
    outcome = await runOnce(deps);
  } catch (e) {
    outcome = 'error';
    log('worker error', { reason: (e as Error).message });
  }
  if (outcome !== last && (outcome === 'idle' || outcome === 'james_unavailable')) {
    log(outcome === 'idle' ? 'no queued jobs' : 'James unavailable or model not installed; jobs stay queued');
  }
  last = outcome;
  if (once) {
    process.exitCode = outcome === 'error' ? 1 : 0;
    break;
  }
  if (outcome !== 'done' && outcome !== 'handed_back') await new Promise((r) => setTimeout(r, cfg.pollMs));
}
