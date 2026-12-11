// Regenerates packages/contracts/openapi.json. Run after changing a schema or route: npm run contracts:openapi
import { writeFileSync } from 'node:fs';
import { renderOpenApi } from '../src/openapi.ts';

const target = new URL('../openapi.json', import.meta.url);
writeFileSync(target, renderOpenApi());
console.log(`Wrote ${target.pathname}`);
