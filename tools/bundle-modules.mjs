// Writes modules/all.json: every module in modules/index.json, in order, in one file. Run by the deploy only
// (.github/workflows/ci.yml); the file is not in the repo, and the app works without it, only slower to start.
import { readFileSync, writeFileSync } from 'node:fs';
const read = f => JSON.parse(readFileSync(new URL('../modules/' + f, import.meta.url), 'utf8'));
const all = read('index.json').modules.map(read);
writeFileSync(new URL('../modules/all.json', import.meta.url), JSON.stringify(all));
console.log(all.length, 'modules in one file');
