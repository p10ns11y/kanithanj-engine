import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
// Single golden fixture, owned by core. The lab never keeps its own copy.
export const FIXTURE = fileURLToPath(new URL('../../../core/tests/fixtures/events.jsonl', import.meta.url));
export const RAW = readFileSync(FIXTURE, 'utf8');
export const LINES = RAW.split('\n').filter(Boolean).map((l) => JSON.parse(l));
