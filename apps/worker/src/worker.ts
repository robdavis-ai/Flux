// One pass of the pull-based worker (design pack: "How the worker reaches James").
// Outbound calls only: it asks the Flux API for work and calls James on the same machine.
import type { ClaimResponse, FailRequest, ResultRequest } from '@flux/contracts';
import { chat, jamesModel, JamesInvalidOutput, JamesUnavailable, type JamesConfig } from './james.ts';

export interface WorkerDeps {
  apiBaseUrl: string;
  getToken: () => Promise<string>;
  james: JamesConfig;
  log: (msg: string, extra?: Record<string, unknown>) => void;
}

export type RunOnceOutcome = 'idle' | 'james_unavailable' | 'done' | 'handed_back' | 'stale_result';

export async function runOnce(d: WorkerDeps): Promise<RunOnceOutcome> {
  const api = async (path: string, body?: unknown) =>
    fetch(`${d.apiBaseUrl}${path}`, {
      method: 'POST',
      headers: { authorization: `Bearer ${await d.getToken()}`, ...(body ? { 'content-type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });

  // Do not take work James cannot do: jobs stay queued until James is back (A05).
  const model = await jamesModel(d.james);
  if (!model) return 'james_unavailable';

  const claimRes = await api('/v1/worker/jobs/claim');
  if (claimRes.status === 204) return 'idle';
  if (!claimRes.ok) throw new Error(`claim failed: HTTP ${claimRes.status} ${await claimRes.text()}`);
  const job = (await claimRes.json()) as ClaimResponse;
  d.log('claimed job', { jobId: job.jobId, leaseExpiresAt: job.leaseExpiresAt });

  // Keep the lease alive while James works: renew at half of the remaining lease time.
  let leaseExpiresAt = new Date(job.leaseExpiresAt).getTime();
  let renewTimer: NodeJS.Timeout | undefined;
  const scheduleRenew = () => {
    const wait = Math.max(1000, (leaseExpiresAt - Date.now()) / 2);
    renewTimer = setTimeout(async () => {
      try {
        const r = await api(`/v1/worker/jobs/${job.jobId}/renew`, { leaseId: job.leaseId });
        if (r.ok) {
          leaseExpiresAt = new Date(((await r.json()) as { leaseExpiresAt: string }).leaseExpiresAt).getTime();
          scheduleRenew();
        } else d.log('lease renewal refused', { jobId: job.jobId, status: r.status });
      } catch (e) {
        d.log('lease renewal failed', { jobId: job.jobId, reason: (e as Error).message });
        scheduleRenew();
      }
    }, wait);
  };
  scheduleRenew();

  let text: string;
  const started = Date.now();
  try {
    text = await chat(d.james, job.input.prompt);
  } catch (e) {
    clearTimeout(renewTimer);
    const code: FailRequest['code'] = e instanceof JamesUnavailable ? 'ai_unavailable' : e instanceof JamesInvalidOutput ? 'invalid_ai_output' : 'worker_error';
    d.log('job handed back', { jobId: job.jobId, code, reason: (e as Error).message });
    const fail: FailRequest = { leaseId: job.leaseId, code };
    await api(`/v1/worker/jobs/${job.jobId}/fail`, fail);
    return 'handed_back';
  }
  clearTimeout(renewTimer);

  const result: ResultRequest = { leaseId: job.leaseId, output: { text }, model };
  const res = await api(`/v1/worker/jobs/${job.jobId}/result`, result);
  // Log sizes and IDs, never the model's text.
  d.log(res.ok ? 'result accepted' : 'result refused', { jobId: job.jobId, status: res.status, ms: Date.now() - started, chars: text.length, model: model.name, digest: model.digest });
  if (res.status === 409) return 'stale_result';
  if (!res.ok) throw new Error(`result failed: HTTP ${res.status} ${await res.text()}`);
  return 'done';
}
