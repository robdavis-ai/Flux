import { describe, expect, it } from 'vitest';
import { loadWorkerConfig } from '../src/config.ts';

const base = {
  FLUX_WORKER_API_BASE_URL: 'https://localhost:7443',
  FLUX_AI_BASE_URL: 'http://127.0.0.1:11435',
  FLUX_AI_MODEL: 'gpt-oss:20b',
  FLUX_AI_FORBIDDEN_PORTS: '11434,8765,3000,8790',
  FLUX_AUTH_MODE: 'dev',
  FLUX_DEV_JWT_SECRET: 'a-local-test-secret-that-is-long-enough',
};

describe('worker configuration', () => {
  it('accepts James on loopback', () => {
    expect(loadWorkerConfig(base).ai.baseUrl).toBe('http://127.0.0.1:11435');
    expect(loadWorkerConfig({ ...base, FLUX_AI_BASE_URL: 'http://localhost:11435' }).ai.baseUrl).toBe('http://localhost:11435');
  });

  it.each(['http://192.168.1.20:11435', 'https://models.example.com', 'http://james.local:11435'])('refuses to start when the AI URL is not loopback (%s)', (url) => {
    expect(() => loadWorkerConfig({ ...base, FLUX_AI_BASE_URL: url })).toThrow(/must point at this machine/);
  });

  it('refuses ports that belong to other local services', () => {
    expect(() => loadWorkerConfig({ ...base, FLUX_AI_BASE_URL: 'http://127.0.0.1:11434' })).toThrow(/FLUX_AI_FORBIDDEN_PORTS/);
  });

  it('needs https to the API unless plain HTTP is explicitly allowed for tests', () => {
    expect(() => loadWorkerConfig({ ...base, FLUX_WORKER_API_BASE_URL: 'http://localhost:7443' })).toThrow(/https/);
    expect(loadWorkerConfig({ ...base, FLUX_WORKER_API_BASE_URL: 'http://localhost:7443', FLUX_ALLOW_PLAIN_HTTP: 'true' }).apiBaseUrl).toBe('http://localhost:7443');
  });

  it('names the missing setting', () => {
    expect(() => loadWorkerConfig({ ...base, FLUX_AI_MODEL: '' })).toThrow(/FLUX_AI_MODEL/);
  });
});
