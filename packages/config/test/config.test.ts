import { describe, expect, it } from 'vitest';
import { assertLoopbackUrl, assertPortAllowed, loadAuthConfig } from '../src/index.ts';

describe('shared configuration', () => {
  it('refuses reserved ports', () => {
    expect(() => assertPortAllowed(11434, 'FLUX_API_PORT', { FLUX_RESERVED_PORTS: '11434,8765' })).toThrow(/FLUX_RESERVED_PORTS/);
    expect(() => assertPortAllowed(7443, 'FLUX_API_PORT', { FLUX_RESERVED_PORTS: '11434,8765' })).not.toThrow();
  });

  it('accepts only loopback AI URLs', () => {
    expect(assertLoopbackUrl('http://127.0.0.1:11435', 'X').port).toBe('11435');
    expect(() => assertLoopbackUrl('http://10.0.0.5:11435', 'X')).toThrow(/this machine/);
    expect(() => assertLoopbackUrl('not a url', 'X')).toThrow(/valid URL/);
  });

  it('needs the tenant and audiences in entra mode', () => {
    expect(() => loadAuthConfig({ FLUX_AUTH_MODE: 'entra', FLUX_API_AUDIENCES: 'api://x' })).toThrow(/FLUX_ENTRA_TENANT_ID/);
    expect(() => loadAuthConfig({ FLUX_AUTH_MODE: 'entra', FLUX_ENTRA_TENANT_ID: 't' })).toThrow(/FLUX_API_AUDIENCES/);
    expect(loadAuthConfig({ FLUX_AUTH_MODE: 'entra', FLUX_ENTRA_TENANT_ID: 't', FLUX_API_AUDIENCES: 'api://x, client-x' }).audiences).toEqual(['api://x', 'client-x']);
  });

  it('needs a long dev secret in dev mode', () => {
    expect(() => loadAuthConfig({ FLUX_AUTH_MODE: 'dev', FLUX_DEV_JWT_SECRET: 'short' })).toThrow(/32/);
  });
});
