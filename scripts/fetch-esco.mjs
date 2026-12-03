// Fetch every ESCO occupation (EU, CC BY 4.0) with English labels, ISCO code and description.
// Writes data/raw/esco/occupations.json.
// ⚠️ The ESCO search API's "offset" is a PAGE INDEX, not a row offset.
// ⚠️ Some pages return HTTP 500 with full=true (one bad record poisons the page): such a page is
//    retried one record at a time, and a record that still fails is skipped and reported.
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Z]:)/, '$1')), '..');
const OUT = path.join(ROOT, 'data', 'raw', 'esco');
fs.mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const PAGE = 50;

async function search(limit, page, tries = 3) {
  const url = `https://ec.europa.eu/esco/api/search?type=occupation&language=en&limit=${limit}&offset=${page}&full=true`;
  for (let t = 0; t < tries; t++) {
    try { const r = await fetch(url); if (r.ok) return await r.json(); }
    catch { /* retry */ }
    await sleep(1500);
  }
  return null;
}

const pick = (o) => ({
  uri: o.uri,
  code: o.code,
  title: o.preferredLabel?.en || o.title,
  alt: o.alternativeLabel?.en || [],
  description: o.description?.en?.literal || '',
});

const all = [];
const skipped = [];
let total = Infinity;
for (let page = 0; page * PAGE < total; page++) {
  const d = await search(PAGE, page);
  if (d) {
    total = d.total;
    for (const o of d._embedded?.results || []) all.push(pick(o));
  } else {
    for (let i = page * PAGE; i < Math.min((page + 1) * PAGE, total); i++) {
      const one = await search(1, i, 2);
      const o = one?._embedded?.results?.[0];
      if (o) all.push(pick(o)); else skipped.push(i);
      await sleep(300);
    }
  }
  process.stdout.write(`${all.length}/${total} `);
  await sleep(600);
}
fs.writeFileSync(path.join(OUT, 'occupations.json'), JSON.stringify(all));
console.log('\nESCO occupations', all.length, 'labels', all.reduce((n, o) => n + 1 + o.alt.length, 0), 'skipped', skipped.length, skipped.join(','));
