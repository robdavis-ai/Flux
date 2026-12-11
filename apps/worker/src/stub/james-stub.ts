// James stub: a tiny Ollama-compatible server (/api/tags, /api/chat) for laptops, the dev
// container and CI, so nothing needs the real model. npm run james-stub
// FLUX_STUB_MODE: ok (default) | down (every call 503) | chat-down (tags ok, chat 503)
import { createServer, type Server } from 'node:http';

export const STUB_MODEL = 'james-stub';
export const STUB_DIGEST = 'stub-digest-0001';
export const STUB_REPLY = 'Ready to read the Project Kestrel meeting notes.';

export function createStubServer(mode: () => string = () => process.env.FLUX_STUB_MODE ?? 'ok', model = process.env.FLUX_STUB_MODEL ?? STUB_MODEL): Server {
  return createServer((req, res) => {
    const send = (status: number, body: unknown) => {
      res.writeHead(status, { 'content-type': 'application/json' });
      res.end(JSON.stringify(body));
    };
    const m = mode();
    if (m === 'down') return send(503, { error: 'stub is down' });
    if (req.method === 'GET' && req.url === '/api/tags') return send(200, { models: [{ name: model, model, digest: STUB_DIGEST }] });
    if (req.method === 'POST' && req.url === '/api/chat') {
      if (m === 'chat-down') return send(503, { error: 'model failed to load' });
      let raw = '';
      req.on('data', (c) => (raw += c));
      req.on('end', () => {
        const body = JSON.parse(raw) as { model: string };
        send(200, { model: body.model, message: { role: 'assistant', content: STUB_REPLY }, done: true });
      });
      return;
    }
    send(404, { error: 'not found' });
  });
}

if (process.argv[1]?.endsWith('james-stub.ts')) {
  const port = Number(process.env.FLUX_STUB_PORT ?? 11535);
  createStubServer().listen(port, '127.0.0.1', () => console.log(`James stub (Ollama-compatible) on http://127.0.0.1:${port}, model "${process.env.FLUX_STUB_MODEL ?? STUB_MODEL}"`));
}
