// flux.james.draft v1: schema validation plus the source checks from design pack section 6.
import { Ajv2020 } from 'ajv/dist/2020.js';
import addFormatsModule from 'ajv-formats';
import { readFileSync } from 'node:fs';
import type { Segment } from './transcript.ts';

const addFormats = addFormatsModule as unknown as (ajv: Ajv2020) => Ajv2020;

const load = (name: string) => JSON.parse(readFileSync(new URL(`../../contracts/${name}`, import.meta.url), 'utf8'));

export const CONTRACT = 'flux.james.draft/1';
export const requestSchema = load('james-draft-request.v1.schema.json');
export const resultSchema = load('james-draft-result.v1.schema.json');
export const modelOutputSchema = load('james-model-output.v1.schema.json');

const ajv = new Ajv2020({ allErrors: true, strict: false });
addFormats(ajv);
export const validateRequestSchema = ajv.compile(requestSchema);
export const validateResultSchema = ajv.compile(resultSchema);
export const validateModelOutputSchema = ajv.compile(modelOutputSchema);

export interface ProposalIn {
  type: 'action';
  fields: { action: string; owner: string; due: string };
  evidence: { segmentId: string; excerpt: string }[];
  flags: string[];
  confidence: 'low' | 'medium' | 'high';
}

export interface DraftResult {
  contract: string;
  jobId: string;
  transcriptVersionId: string;
  model: { name: string; server: string };
  proposals: ProposalIn[];
}

export interface CheckedProposal {
  fields: { action: string; owner: string; due: string | null };
  evidence: { segmentId: string; excerpt: string; start: number; end: number }[];
  flags: string[];
  confidence: string;
}

export type ValidationOutcome =
  | { ok: true; proposals: CheckedProposal[]; dropped: number }
  | { ok: false; code: 'invalid_ai_output'; reason: string };

const normalise = (s: string) => s.replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/\s+/g, ' ').trim().toLowerCase();

/**
 * Core-side validation (design pack section 6):
 *  1. Reject the whole result if it fails the schema or names another job or transcript version.
 *  2. Drop any proposal whose excerpt is not found in the cited segment (count only, never log text).
 *  3. Flag missing_owner (blank or not a member) and missing_due (blank or not a date).
 *  4. Everything is stored as a draft; nothing here can publish.
 */
export function validateDraftResult(
  result: unknown,
  expect: { jobId: string; transcriptVersionId: string; segments: Segment[]; members: string[] },
): ValidationOutcome {
  if (!validateResultSchema(result)) {
    return { ok: false, code: 'invalid_ai_output', reason: `schema: ${ajv.errorsText(validateResultSchema.errors)}` };
  }
  const r = result as DraftResult;
  if (r.jobId !== expect.jobId) return { ok: false, code: 'invalid_ai_output', reason: 'jobId does not match' };
  if (r.transcriptVersionId !== expect.transcriptVersionId) {
    return { ok: false, code: 'invalid_ai_output', reason: 'transcriptVersionId does not match' };
  }
  const bySegment = new Map(expect.segments.map((s) => [s.segmentId, s]));
  const members = new Set(expect.members.map(normalise));
  const proposals: CheckedProposal[] = [];
  let dropped = 0;

  for (const p of r.proposals) {
    const evidence: CheckedProposal['evidence'] = [];
    let allFound = true;
    for (const e of p.evidence) {
      const seg = bySegment.get(e.segmentId);
      const start = seg ? normalise(seg.text).indexOf(normalise(e.excerpt)) : -1;
      if (!seg || start < 0) {
        allFound = false;
        break;
      }
      evidence.push({ segmentId: e.segmentId, excerpt: e.excerpt, start, end: start + normalise(e.excerpt).length });
    }
    if (!allFound) {
      dropped++;
      continue;
    }
    const owner = p.fields.owner.trim();
    const due = p.fields.due.trim();
    const flags = new Set(p.flags.filter((f) => ['low_confidence'].includes(f)));
    if (!owner || !members.has(normalise(owner))) flags.add('missing_owner');
    const dueOk = /^\d{4}-\d{2}-\d{2}$/.test(due) && !Number.isNaN(Date.parse(due));
    if (!dueOk) flags.add('missing_due');
    if (p.confidence === 'low') flags.add('low_confidence');
    proposals.push({
      fields: { action: p.fields.action.trim(), owner, due: dueOk ? due : null },
      evidence,
      flags: [...flags].sort(),
      confidence: p.confidence,
    });
  }
  return { ok: true, proposals, dropped };
}
