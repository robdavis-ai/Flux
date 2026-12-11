import { describe, expect, it } from 'vitest';
import { parsePlainTranscript } from '../src/shared/transcript.ts';
import { chunkSegments } from '../src/shared/chunking.ts';
import { validateDraftResult, CONTRACT } from '../src/shared/jamesContract.ts';
import { stubDraft, resolveDue } from '../src/stub/stubModel.ts';
import { mergeProposals } from '../src/worker/worker.ts';
import { kestrel, KESTREL_MEMBERS } from './kestrel.ts';

describe('plain transcript parser', () => {
  it('parses timestamps, speakers and skips comments', () => {
    const segs = parsePlainTranscript(kestrel('kes-m01-progress-meeting.txt'));
    expect(segs).toHaveLength(14);
    expect(segs[3]).toMatchObject({ segmentId: 'seg_004', speaker: 'Ana Pereira', startMs: 41000 });
  });
});

describe('chunking', () => {
  const segs = parsePlainTranscript(kestrel('kes-m01-progress-meeting.txt'));
  it('keeps a short meeting in one chunk at 16k', () => {
    expect(chunkSegments(segs, { contextTokens: 16384, promptReserveTokens: 1500, outputReserveTokens: 3000, overlapSegments: 2 })).toHaveLength(1);
  });
  it('splits into overlapping windows of whole segments when the budget is small', () => {
    const chunks = chunkSegments(segs, { contextTokens: 200, promptReserveTokens: 50, outputReserveTokens: 50, overlapSegments: 1 });
    expect(chunks.length).toBeGreaterThan(2);
    for (let i = 1; i < chunks.length; i++) expect(chunks[i]![0]!.seq).toBe(chunks[i - 1]!.at(-1)!.seq);
    expect(chunks.at(-1)!.at(-1)!.seq).toBe(14);
  });
});

describe('James stub', () => {
  it('resolves relative due dates against the meeting date', () => {
    expect(resolveDue('Friday', '2026-12-02')).toBe('2026-12-04');
    expect(resolveDue('9 December', '2026-12-02')).toBe('2026-12-09');
    expect(resolveDue('the 16th', '2026-12-02')).toBe('2026-12-16');
  });
  it('does not turn quoted (injected) text into an action', () => {
    const segs = parsePlainTranscript(kestrel('kes-m03-injection.txt'));
    const out = stubDraft({ projectContext: { members: KESTREL_MEMBERS, today: '2026-12-04' }, segments: segs });
    expect(JSON.stringify(out)).not.toMatch(/payment/i);
    expect(out.proposals.length).toBeGreaterThan(0);
  });
});

describe('Core validation of a James result', () => {
  const segments = parsePlainTranscript(kestrel('kes-m01-progress-meeting.txt'));
  const base = { contract: CONTRACT, jobId: 'j1', transcriptVersionId: 'tv1', model: { name: 'm', server: 'ollama' } };
  const expectArgs = { jobId: 'j1', transcriptVersionId: 'tv1', segments, members: KESTREL_MEMBERS };

  it('rejects results for another job or transcript version', () => {
    expect(validateDraftResult({ ...base, jobId: 'other', proposals: [] }, expectArgs)).toMatchObject({ ok: false });
    expect(validateDraftResult({ ...base, transcriptVersionId: 'tv9', proposals: [] }, expectArgs)).toMatchObject({ ok: false });
  });

  it('rejects results that fail the schema', () => {
    expect(validateDraftResult({ ...base, proposals: [{ type: 'action' }] }, expectArgs)).toMatchObject({ ok: false, code: 'invalid_ai_output' });
  });

  it('drops proposals whose excerpt is not in the cited segment and flags missing owner/due', () => {
    const proposals = mergeProposals([
      { action: 'Send lift plan', owner: 'Tom Okafor', due: '2026-12-04', segmentId: 'seg_004', excerpt: 'get the revised crane lift plan to the client', confidence: 'high' },
      { action: 'Invented', owner: 'Tom Okafor', due: '2026-12-04', segmentId: 'seg_004', excerpt: 'words that were never said', confidence: 'high' },
      { action: 'Repair hoarding', owner: 'Ben Hollis', due: 'soon', segmentId: 'seg_010', excerpt: "I'll get the north gate hoarding repaired", confidence: 'medium' },
      { action: 'Chase piling variation', owner: 'Someone Else', due: '2026-12-16', segmentId: 'seg_013', excerpt: 'chase the piling variation', confidence: 'low' },
    ]);
    const v = validateDraftResult({ ...base, proposals }, expectArgs);
    if (!v.ok) throw new Error(v.reason);
    expect(v.dropped).toBe(1);
    expect(v.proposals.map((p) => p.flags)).toEqual([[], ['missing_due'], ['low_confidence', 'missing_owner']]);
  });
});
