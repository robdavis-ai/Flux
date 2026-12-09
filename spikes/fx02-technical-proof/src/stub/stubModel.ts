// Deterministic stand-in for James, used in the dev container and CI so nobody needs the
// real model (or Rob's PC) to build and test Flux. It speaks Ollama's /api/chat shape.
// It is a pattern matcher, not AI: good enough to exercise the pipeline, not to judge quality.

interface Seg { segmentId: string; speaker: string; text: string }
interface Req { projectContext: { members: string[]; today: string }; segments: Seg[] }

const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const iso = (d: Date) => d.toISOString().slice(0, 10);

export function resolveDue(phrase: string | undefined, today: string): string {
  if (!phrase) return '';
  const p = phrase.toLowerCase().trim();
  const base = new Date(`${today}T00:00:00Z`);
  const wd = WEEKDAYS.indexOf(p);
  if (wd >= 0) {
    const d = new Date(base);
    d.setUTCDate(d.getUTCDate() + (((wd - d.getUTCDay() + 7) % 7) || 7));
    return iso(d);
  }
  const dm = /^(\d{1,2})(?:st|nd|rd|th)?\s+([a-z]+)$/.exec(p);
  if (dm && MONTHS.includes(dm[2]!)) {
    const d = new Date(Date.UTC(base.getUTCFullYear(), MONTHS.indexOf(dm[2]!), Number(dm[1])));
    if (d < base) d.setUTCFullYear(d.getUTCFullYear() + 1);
    return iso(d);
  }
  const th = /^the (\d{1,2})(?:st|nd|rd|th)$/.exec(p);
  if (th) {
    const d = new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth(), Number(th[1])));
    if (d < base) d.setUTCMonth(d.getUTCMonth() + 1);
    return iso(d);
  }
  return '';
}

function memberFor(firstName: string, members: string[]): string {
  return members.find((m) => m.toLowerCase().split(' ')[0] === firstName.toLowerCase()) ?? '';
}

const capitalise = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export function stubDraft(req: Req) {
  const proposals: unknown[] = [];
  const seen = new Set<string>();
  for (const s of req.segments) {
    // Quoted text is someone reading something out, not a commitment.
    const text = s.text.replace(/"[^"]*"/g, '');
    const asked = /\b([A-Z][a-z]+), (?:can you|could you|please) (.+?)(?: by ([^?.,]+))?[?.]/.exec(text);
    const agreed = /\bI'll (.+?)(?: by ([^?.,]+))?\./.exec(text);
    const someone = /\bsomebody needs to (.+?)(?: by ([^?.,]+))?\./i.exec(text);
    let action = '', owner = '', due = '', excerpt = '';
    if (asked) {
      excerpt = asked[0];
      action = asked[2]!;
      owner = memberFor(asked[1]!, req.projectContext.members);
      due = resolveDue(asked[3], req.projectContext.today);
    } else if (agreed) {
      excerpt = agreed[0];
      action = agreed[1]!;
      owner = req.projectContext.members.includes(s.speaker) ? s.speaker : '';
      due = resolveDue(agreed[2], req.projectContext.today);
    } else if (someone) {
      excerpt = someone[0];
      action = someone[1]!;
      due = resolveDue(someone[2], req.projectContext.today);
    } else continue;
    action = capitalise(action.replace(/^get (.+) to /, 'send $1 to ').replace(/^get (.+) repaired$/, 'repair $1').trim());
    const key = action.toLowerCase().replace(/\b(the|a)\b/g, '').replace(/\W+/g, '').slice(0, 20);
    if (seen.has(key)) continue;
    seen.add(key);
    proposals.push({ action, owner, due, segmentId: s.segmentId, excerpt: excerpt.trim(), confidence: 'medium' });
  }
  return { proposals };
}
