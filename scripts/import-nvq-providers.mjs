// Import the parts of an "nvq_providers_enriched.js" file (window.__NVQ_DATA__ = {...}, a scrape of the TVEC
// register made 2026-05-12, with National Competency Standard unit titles) that we can stand behind:
//   centre phone + provider type (by TVEC registration number) and NCS unit titles (by course name).
// Left out on purpose: contact_person (personal names), _overview_templates (generated marketing text, not TVEC),
// geocoded coordinates (street-level guesses), and courses/centres not in today's register (may have closed).
// Usage: node scripts/import-nvq-providers.mjs <path-to-nvq_providers_enriched.js>   -> data/nvq-providers.json
// The file is parsed as JSON, never executed.
import fs from 'node:fs';
const src = process.argv[2];
if (!src) { console.error('usage: node scripts/import-nvq-providers.mjs <file.js>'); process.exit(1); }
let t = fs.readFileSync(src, 'utf8').trim();
t = t.slice(t.indexOf('{')).replace(/;\s*$/, '');
const d = JSON.parse(t);
const norm = (s) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
const centres = {};
for (const x of d.institutes) {
  const phone = String(x.telephone || '').replace(/\D/g, '');
  centres[x.reg_no] = { name: x.center_name, type: x.provider_type, phone: phone.length >= 9 ? phone : null };
}
const courseNcs = {};
for (const x of d.institutes) for (const c of x.courses) if (c.ncs_code) courseNcs[norm(c.course_name)] = c.ncs_code;
const ncs = {};
for (const [code, u] of Object.entries(d._ncs_units)) if (u.unit_titles?.length) ncs[code] = { name: u.ncs_name, units: u.unit_titles };
fs.writeFileSync('data/nvq-providers.json', JSON.stringify({
  source: 'nvq_providers_enriched.js: TVEC register scrape of ' + d._meta.generated + ', with National Competency Standard (NCS) unit titles',
  centres, courseNcs, ncs }, null, 1));
console.log(Object.keys(centres).length, 'centres;', Object.keys(courseNcs).length, 'course->NCS links;', Object.keys(ncs).length, 'NCS unit lists');
