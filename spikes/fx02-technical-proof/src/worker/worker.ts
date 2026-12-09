// Pull-based worker (design pack: "How the worker reaches James").
// Outbound calls only: it asks the Flux API for work and calls James on the same machine.
import { chunkSegments, type ChunkOptions } from '../shared/chunking.ts';
import { CONTRACT, type ProposalIn } from '../shared/jamesContract.ts';
import type { Segment } from '../shared/transcript.ts';
import { draftChunk, jamesHealthy, JamesInvalidOutput, JamesUnavailable, type JamesConfig, type ModelProposal } from './jamesClient.ts';

export interface WorkerDeps {
  apiBaseUrl: string;
  getToken: () => Promise<string>;
  james: JamesConfig;
  chunking: Omit<ChunkOptions, 'contextTokens'>;
  log: (msg: string, extra?: Record<string, unknown>) => void;
  /** Lets tests and self-signed local certificates plug in a custom fetch. */
  fetchImpl?: typeof fetch;
}

export type RunOnceOutcome = 'idle' | 'james_unavailable' | 'done' | 'failed' | 'handed_back';

const normalise = (s: string) => s.toLowerCase().replace(/[^a-z0-9 ]/g, '').replace(/\s+/g, ' ').trim();

/** Merge chunk results, dropping duplicates produced by the overlap between windows. */
export function mergeProposals(all: ModelProposal[]): ProposalIn[] {
  const seen = new Map<string, ProposalIn>();
  for (const p of all) {
    const key = `${normalise(p.action)}|${normalise(p.owner)}`;
    if (seen.has(key)) continue;
    seen.set(key, {
      type: 'action',
      fields: { action: p.action, owner: p.owner, due: p.due },
      evidence: [{ segmentId: p.segmentId, excerpt: p.excerpt }],
      flags: [],
      confidence: p.confidence,
    });
  }
  return [...seen.values()];
}

export async function runOnce(d: WorkerDeps): Promise<RunOnceOutcome> {
  const f = d.fetchImpl ?? fetch;
  const api = async (method: string, path: string, body?: unknown) => {
    const res = await f(new URL(path, d.apiBaseUrl), {
      method,
      headers: { authorization: `Bearer ${await d.getToken()}`, ...(body ? { 'content-type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    return res;
  };

  // Do not take work James cannot do: jobs simply stay queued (A05).
  if (!(await jamesHealthy(d.james))) return 'james_unavailable';

  const claim = await api('POST', '/v1/worker/jobs/claim');
  if (claim.status === 204) return 'idle';
  if (!claim.ok) throw new Error(`claim failed: HTTP ${claim.status} ${await claim.text()}`);
  const { jobId } = (await claim.json()) as { jobId: string };
  d.log('claimed job', { jobId });

  const inputRes = await api('GET', `/v1/worker/jobs/${jobId}/input`);
  if (!inputRes.ok) throw new Error(`input failed: HTTP ${inputRes.status}`);
  const input = (await inputRes.json()) as {
    transcriptVersionId: string;
    projectContext: { projectCode: string; members: string[]; today: string };
    segments: Segment[];
  };

  const chunks = chunkSegments(input.segments, { ...d.chunking, contextTokens: d.james.contextTokens });
  const proposals: ModelProposal[] = [];
  try {
    for (const [i, segments] of chunks.entries()) {
      const started = Date.now();
      proposals.push(
        ...(await draftChunk(d.james, {
          contract: CONTRACT,
          jobId,
          projectContext: input.projectContext,
          transcriptVersionId: input.transcriptVersionId,
          segments: segments.map((s) => ({ segmentId: s.segmentId, speaker: s.speaker, startMs: s.startMs, text: s.text })),
          want: ['action'],
          chunkIndex: i,
          chunkCount: chunks.length,
        })),
      );
      d.log('chunk drafted', { jobId, chunk: `${i + 1}/${chunks.length}`, segments: segments.length, ms: Date.now() - started });
    }
  } catch (e) {
    const code = e instanceof JamesUnavailable ? 'ai_unavailable' : e instanceof JamesInvalidOutput ? 'invalid_ai_output' : 'worker_error';
    d.log('job handed back', { jobId, code, reason: (e as Error).message });
    await api('POST', `/v1/worker/jobs/${jobId}/fail`, { code });
    return 'handed_back';
  }

  const result = {
    contract: CONTRACT,
    jobId,
    transcriptVersionId: input.transcriptVersionId,
    model: { name: d.james.model, server: 'ollama' },
    proposals: mergeProposals(proposals),
  };
  const res = await api('POST', `/v1/worker/jobs/${jobId}/result`, result);
  const outcome = (await res.json()) as Record<string, unknown>;
  d.log(res.ok ? 'result accepted' : 'result rejected', { jobId, status: res.status, ...outcome });
  return res.ok ? 'done' : 'failed';
}
