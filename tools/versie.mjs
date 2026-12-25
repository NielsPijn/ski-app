// node tools/versie.mjs   Zet in sw.js de versie die bij de inhoud van de app hoort. Draai dit na elke wijziging, anders blijven telefoons op de oude versie.
import { readFileSync, writeFileSync } from 'node:fs'; import { createHash } from 'node:crypto'; import { pathToFileURL } from 'node:url';
const at = p => new URL('../' + p, import.meta.url), sw = readFileSync(at('sw.js'), 'utf8');
export const APP = [...sw.match(/const APP = \[(.*?)\]/s)[1].matchAll(/'(.+?)'/g)].map(m => m[1]), now = sw.match(/const V = '(.+?)'/)[1];
export const want = 'pistewijs-' + APP.filter(f => f !== './').reduce((h, f) => h.update(readFileSync(at(f))), createHash('sha1')).digest('hex').slice(0, 8);
if (import.meta.url === pathToFileURL(process.argv[1]).href) { writeFileSync(at('sw.js'), sw.replace(`'${now}'`, `'${want}'`)); console.log(now === want ? 'versie klopt al' : 'nieuwe versie', want); }
