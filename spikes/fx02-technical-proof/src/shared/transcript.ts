// Minimal plain-text transcript parser for the proof only.
// Format: one utterance per line, "[hh:mm:ss] Speaker Name: text" (timestamp optional),
// "#" lines are comments. FX-08 replaces this with real .vtt/.docx/.txt parsers.

export interface Segment {
  segmentId: string;
  seq: number;
  speaker: string;
  startMs: number | null;
  text: string;
}

const LINE = /^(?:\[(\d{1,2}):(\d{2}):(\d{2})\]\s*)?([^:]{1,80}):\s*(.+)$/;

export function parsePlainTranscript(raw: string): Segment[] {
  const segments: Segment[] = [];
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const m = LINE.exec(trimmed);
    const seq = segments.length + 1;
    const segmentId = `seg_${String(seq).padStart(3, '0')}`;
    if (!m) {
      segments.push({ segmentId, seq, speaker: 'Unknown', startMs: null, text: trimmed });
      continue;
    }
    const [, h, mi, s, speaker, text] = m;
    const startMs = h ? ((Number(h) * 60 + Number(mi)) * 60 + Number(s)) * 1000 : null;
    segments.push({ segmentId, seq, speaker: speaker!.trim(), startMs, text: text!.trim() });
  }
  return segments;
}
