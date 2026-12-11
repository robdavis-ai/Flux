import { readFileSync } from 'node:fs';

/** Reads a synthetic Project Kestrel transcript from data/kestrel. */
export const kestrel = (name: string) => readFileSync(new URL(`../../../data/kestrel/${name}`, import.meta.url), 'utf8');
export const KESTREL_MEMBERS = ['Ana Pereira', 'Tom Okafor', 'Priya Raman', 'Ben Hollis', 'Grace Mensah'];
