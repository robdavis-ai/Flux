// Split a transcript into windows of whole segments that fit the model context
// (design pack: "Chunking for the 16k context").

import type { Segment } from './transcript.ts';

export interface ChunkOptions {
  contextTokens: number;
  /** Tokens kept free for the instructions and project context. */
  promptReserveTokens: number;
  /** Tokens kept free for the model's answer. */
  outputReserveTokens: number;
  /** Segments repeated at the start of the next window so a boundary-spanning action is not lost. */
  overlapSegments: number;
}

/** Rough, model-agnostic estimate (about 3.5 characters per token for English). Deliberately conservative. */
export function estimateTokens(text: string): number {
  return Math.ceil(text.length / 3.5);
}

function segmentTokens(s: Segment): number {
  // Allow for the JSON wrapping of each segment as well as its text.
  return estimateTokens(s.text) + estimateTokens(s.speaker) + 20;
}

export function chunkSegments<T extends Segment>(segments: T[], o: ChunkOptions): T[][] {
  const budget = o.contextTokens - o.promptReserveTokens - o.outputReserveTokens;
  if (budget <= 0) throw new Error('Chunk budget is not positive: lower the reserves or raise FLUX_AI_CONTEXT_TOKENS.');
  const chunks: T[][] = [];
  let start = 0;
  while (start < segments.length) {
    let used = 0;
    let end = start;
    while (end < segments.length) {
      const cost = segmentTokens(segments[end]!);
      if (end > start && used + cost > budget) break;
      used += cost;
      end++;
    }
    chunks.push(segments.slice(start, end));
    if (end >= segments.length) break;
    // Step forward, keeping an overlap but always making progress.
    start = Math.max(end - o.overlapSegments, start + 1);
  }
  return chunks;
}
