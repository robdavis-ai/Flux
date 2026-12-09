// Shared helpers for repository scans. Plain Node.js, no dependencies,
// so the scans run anywhere `node` runs (CI, dev container, a customer laptop).
import { execFileSync } from 'node:child_process';
import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';

export const repoRoot = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', '..');

/** Files tracked by git (plus untracked, not ignored), relative to the repo root. */
export function listRepoFiles(root = repoRoot) {
  const out = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', '-z'], {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  return out.split('\0').filter((f) => f && existsSync(path.join(root, f)));
}

const BINARY_EXT = new Set(['.png', '.jpg', '.jpeg', '.gif', '.ico', '.sppkg', '.zip', '.pfx', '.woff', '.woff2', '.ttf']);

export function readText(root, file) {
  if (BINARY_EXT.has(path.extname(file).toLowerCase())) return null;
  const buf = readFileSync(path.join(root, file));
  if (buf.includes(0)) return null;
  return buf.toString('utf8');
}

/** Minimal glob: supports `**`, `*` and literal paths. */
export function globToRegExp(glob) {
  let re = '';
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === '*' && glob[i + 1] === '*') {
      re += '.*';
      i++;
      if (glob[i + 1] === '/') i++;
    } else if (c === '*') re += '[^/]*';
    else if ('.+?^${}()|[]\\'.includes(c)) re += '\\' + c;
    else re += c;
  }
  return new RegExp('^' + re + '$');
}

export function matchesAny(file, globs) {
  return globs.some((g) => globToRegExp(g).test(file));
}

export function loadAllowList(root = repoRoot) {
  const p = path.join(root, 'tools', 'scan', 'allowlist.json');
  return JSON.parse(readFileSync(p, 'utf8'));
}

export function report(name, findings) {
  if (findings.length === 0) {
    console.log(`${name}: OK`);
    return 0;
  }
  console.error(`${name}: ${findings.length} finding(s)`);
  for (const f of findings) console.error(`  ${f.file}:${f.line}  ${f.rule}  ${f.match}`);
  console.error('\nFix the finding, or (only if it is genuinely not an identifier) add a reasoned entry to tools/scan/allowlist.json.');
  return 1;
}

export function lineOf(text, index) {
  return text.slice(0, index).split('\n').length;
}
