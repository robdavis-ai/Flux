// Mints a dev-mode token (FLUX_AUTH_MODE=dev only) for trying the API with curl.
// Usage: npm run dev:token -- --oid dev-user-1 [--worker]
import { loadAuthConfig } from '../src/shared/config.ts';
import { mintDevToken } from '../src/worker/token.ts';
import { arg } from './args.ts';

const auth = loadAuthConfig();
if (auth.mode !== 'dev') throw new Error('dev:token only works with FLUX_AUTH_MODE=dev');
const token = process.argv.includes('--worker')
  ? await mintDevToken({ kind: 'worker', workerRole: auth.workerRole, secret: auth.devSecret! })
  : await mintDevToken({ kind: 'user', oid: arg('oid') ?? 'dev-user-1', scope: auth.userScope, secret: auth.devSecret! });
console.log(token);
