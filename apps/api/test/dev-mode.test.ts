// Dev mode (laptops, dev container, CI): the same claim checks with locally signed tokens.
import { describe, expect, it } from 'vitest';
import { loadAuthConfig } from '@flux/config';
import { mintDevToken } from '@flux/config/dev-token';
import { createVerifier } from '../src/auth.ts';
import { loadApiConfig } from '../src/config.ts';

const env = { FLUX_AUTH_MODE: 'dev', FLUX_DEV_JWT_SECRET: 'a-local-test-secret-that-is-long-enough' };

describe('dev mode', () => {
  it('accepts dev user and worker tokens and still checks the scope', async () => {
    const auth = loadAuthConfig(env);
    const verify = createVerifier(auth);
    expect(await verify(await mintDevToken(auth, { kind: 'user', userId: 'oid-dev-1' }))).toMatchObject({ kind: 'user', userId: 'oid-dev-1' });
    expect(await verify(await mintDevToken(auth, { kind: 'worker', workerId: 'dev-worker' }))).toEqual({ kind: 'worker', workerId: 'dev-worker' });
    await expect(verify(await mintDevToken(auth, { kind: 'user', userId: 'oid-dev-1', scope: 'User.Read' }))).rejects.toThrow(/scope/);
  });

  it('refuses a dev token signed with another secret', async () => {
    const other = loadAuthConfig({ ...env, FLUX_DEV_JWT_SECRET: 'another-local-secret-that-is-long-enough' });
    await expect(createVerifier(loadAuthConfig(env))(await mintDevToken(other, { kind: 'user', userId: 'u' }))).rejects.toThrow(/rejected/);
  });

  it('cannot be exposed beyond this machine', () => {
    expect(() => loadApiConfig({ ...env, FLUX_API_HOST: '0.0.0.0', FLUX_ALLOW_PLAIN_HTTP: 'true' })).toThrow(/only allowed/);
  });

  it('refuses to start without TLS unless plain HTTP is allowed for tests', () => {
    expect(() => loadApiConfig(env)).toThrow(/FLUX_TLS_PFX_PATH/);
    expect(loadApiConfig({ ...env, FLUX_ALLOW_PLAIN_HTTP: 'true' }).port).toBe(7443);
  });

  it('refuses a port reserved for another local service', () => {
    expect(() => loadApiConfig({ ...env, FLUX_ALLOW_PLAIN_HTTP: 'true', FLUX_API_PORT: '8765', FLUX_RESERVED_PORTS: '11434,8765' })).toThrow(/8765/);
  });
});
