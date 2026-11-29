import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const source = fileURLToPath(new URL('../backend/engine.js', import.meta.url));
const target = fileURLToPath(new URL('../apps-script/Engine.gs', import.meta.url));
const engine = await readFile(source, 'utf8');
if (!engine.includes('export const NisargEngine =')) throw new Error('Unexpected backend engine export.');
await writeFile(target, '// Generated from backend/engine.js. Run node scripts/build-apps-script.mjs after changes.\n' + engine.replace('export const NisargEngine =', 'var NisargEngine ='));
console.log('Generated apps-script/Engine.gs.');
