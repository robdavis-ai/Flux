// James stub server: Ollama-compatible /api/tags and /api/chat.
// FLUX_STUB_MODE: ok (default) | down (HTTP 503) | invalid (non-JSON reply)
import { createServer } from 'node:http';
import { stubDraft } from './stubModel.ts';

export function createStubServer(mode = () => process.env.FLUX_STUB_MODE ?? 'ok') {
  return createServer((req, res) => {
    const send = (status: number, body: unknown) => {
      res.writeHead(status, { 'content-type': 'application/json' });
      res.end(JSON.stringify(body));
    };
    if (mode() === 'down') return send(503, { error: 'stub is down' });
    if (req.method === 'GET' && req.url === '/api/tags') return send(200, { models: [{ name: 'james-stub' }] });
    if (req.method === 'POST' && req.url === '/api/chat') {
      let raw = '';
      req.on('data', (c) => (raw += c));
      req.on('end', () => {
        const body = JSON.parse(raw) as { model: string; messages: { role: string; content: string }[] };
        const user = body.messages.find((m) => m.role === 'user');
        const content = mode() === 'invalid' ? 'Sure! Here are the actions: ...' : JSON.stringify(stubDraft(JSON.parse(user!.content)));
        send(200, { model: body.model, message: { role: 'assistant', content }, done: true });
      });
      return;
    }
    send(404, { error: 'not found' });
  });
}

if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith('james-stub.ts')) {
  const port = Number(process.env.FLUX_STUB_PORT ?? 11535);
  createStubServer().listen(port, '127.0.0.1', () => console.log(`James stub (Ollama-compatible) on http://127.0.0.1:${port}`));
}
