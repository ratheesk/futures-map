// Fetch the official TVEC / NVQ course register (nvq.gov.lk TVET Guide), one page per sector.
// Writes data/raw/nvq/<sector>.html and data/nvq-offerings.json.
// Polite: one request at a time, a pause between them.
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Z]:)/, '$1')), '..');
const RAW = path.join(ROOT, 'data', 'raw', 'nvq');
fs.mkdirSync(RAW, { recursive: true });
const BASE = 'https://nvq.gov.lk/TVET_GUIDE/';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const decode = (s) => s.replace(/&amp;/g, '&').replace(/&nbsp;/g, ' ').replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/\s+/g, ' ').trim();

async function get(url) {
  const r = await fetch(url, { headers: { 'User-Agent': 'world-of-work-builder/1.0 (education project)' } });
  if (!r.ok) throw new Error(`${r.status} ${url}`);
  return r.text();
}

const sectorsHtml = await get(BASE + 'trainingSector.php');
const sectors = [...sectorsHtml.matchAll(/<option[^>]*value="(ID\d+)"[^>]*>([^<]+)/g)].map((m) => ({ id: m[1], name: decode(m[2]) }));
console.log(sectors.length, 'sectors');

const offerings = [];
for (const s of sectors) {
  const file = path.join(RAW, s.id + '.html');
  let html;
  if (fs.existsSync(file)) html = fs.readFileSync(file, 'utf8');
  else {
    html = await get(BASE + 'result.php?Selection=5&Parameter=' + encodeURIComponent(`'${s.name}'`));
    fs.writeFileSync(file, html);
    await sleep(1500);
  }
  const tbody = html.split(/<tbody>/i)[1] || '';
  let n = 0;
  for (const row of tbody.split(/<tr[^>]*>/i).slice(1)) {
    const cells = [...row.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)].map((m) => decode(m[1].replace(/<[^>]+>/g, ' ')));
    if (cells.length < 10) continue;
    const [district, providerType, regNo, centre, course, level, months, mode, medium, entry] = cells;
    offerings.push({ sector: s.name, district, providerType, regNo, centre, course, level, months, mode, medium, entry });
    n++;
  }
  console.log(s.name, n);
}
fs.writeFileSync(path.join(ROOT, 'data', 'nvq-offerings.json'), JSON.stringify(offerings));
console.log('offerings', offerings.length, 'courses', new Set(offerings.map((o) => o.course)).size);
