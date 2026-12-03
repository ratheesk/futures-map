// Parse the "Uni-Codes" table of the UGC Student Handbook 2025/2026 (English) into
// data/ugc-courses.json: one record per course of study, with the universities that offer it.
// Input: data/raw/ugc/unicodes.txt  (pdftotext -f 149 -l 155 -raw handbook-2025-26-en.pdf)
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Z]:)/, '$1')), '..');
const txt = fs.readFileSync(path.join(ROOT, 'data/raw/ugc/unicodes.txt'), 'utf8');

const lines = txt.split(/\r?\n/).map((l) => l.trim()).filter((l) =>
  l && !/^- \d+ -$/.test(l) && !/^ACADEMIC YEAR/.test(l) && !/^COURSE OF STUDY/.test(l) && !/Uni-Codes/.test(l));

// Records end in a uni-code like 001A or 123X.
const records = [];
let buf = [];
for (const l of lines) {
  buf.push(l);
  const m = l.match(/\b(\d{3}[A-Z])\s*$/);
  if (m) {
    records.push({ code: m[1], text: buf.join(' ').replace(/\b\d{3}[A-Z]\s*$/, '').replace(/\s+/g, ' ').trim() });
    buf = [];
  }
}

// The university part starts at the first institution word.
const UNI_START = /\b(UNIVERSITY OF|EASTERN UNIVERSITY|SOUTH EASTERN UNIVERSITY|RAJARATA UNIVERSITY|SABARAGAMUWA UNIVERSITY|WAYAMBA UNIVERSITY|UVA WELLASSA UNIVERSITY|TRINCOMALEE CAMPUS|SRIPALEE CAMPUS|SWAMI VIPULANANDA|INSTITUTE|GAMPAHA WICKRAMARACHCHI|THE OPEN UNIVERSITY|UNIVERSITY OF THE VISUAL|VAVUNIYA CAMPUS|UNIVERSITY COLLEGE)/;
const courses = new Map();
const unparsed = [];
for (const r of records) {
  const m = r.text.match(UNI_START);
  if (!m || m.index === 0) { unparsed.push(r); continue; }
  const course = r.text.slice(0, m.index).trim();
  const uni = r.text.slice(m.index).trim();
  const num = r.code.slice(0, 3);
  const key = course;
  if (!courses.has(key)) courses.set(key, { course, codes: [], universities: [] });
  const c = courses.get(key);
  c.codes.push(r.code);
  if (!c.universities.includes(uni)) c.universities.push(uni);
}

const titleCase = (s) => s.toLowerCase().replace(/\b([a-z])/g, (x) => x.toUpperCase())
  .replace(/\b(Of|And|In|The|For|With)\b/g, (x) => x.toLowerCase()).replace(/\(([a-z]{1,3})\)/gi, (x) => x.toUpperCase())
  .replace(/\bIt\b/g, 'IT').replace(/\bIct\b/g, 'ICT').replace(/\bTesl\b/g, 'TESL').replace(/^./, (x) => x.toUpperCase());

// ---- Which A/L stream can enter which course: handbook section 2.1, lines "(1) ARTS STREAM" ... "(8)".
// Input: data/raw/ugc/hb.txt (pdftotext -layout). Section (8) = open to students from different streams.
const hb = fs.readFileSync(path.join(ROOT, 'data/raw/ugc/hb.txt'), 'utf8').split(/\r?\n/);
const STREAMS = { 1: 'arts', 2: 'commerce', 3: 'bio', 4: 'physical', 5: 'etech', 6: 'biotech', 7: 'etech|biotech', 8: 'any' };
const start = hb.findIndex((l) => /^\(1\) ARTS STREAM/.test(l.trim()));
const end = hb.findIndex((l, i) => i > start && /2\.2 G\.C\.E\. \(Advanced Level\) subject pre-requisites/.test(l));
const streamOf = new Map(); // normalised course name -> Set(stream)
const nk = (s) => s.toLowerCase().replace(/\(.*?\)/g, ' ').replace(/[^a-z]+/g, ' ').trim();
let cur = null;
for (const raw of hb.slice(start, end)) {
  const l = raw.trim();
  const h = l.match(/^\((\d)\)\s+(.*)$/);
  if (h) {
    cur = STREAMS[h[1]];
    if (h[1] === '7') add('Information Communication Technology');
    continue;
  }
  const m = l.match(/^(\d{1,2})\.\s+(.+?)(\s{2,}.*)?$/);
  if (m && cur) add(m[2]);
}
function add(name) {
  const k = nk(name);
  if (!streamOf.has(k)) streamOf.set(k, new Set());
  for (const s of cur.split('|')) streamOf.get(k).add(s);
}

const out = [...courses.values()].map((c) => {
  const k = nk(c.course);
  let st = streamOf.get(k);
  if (!st) for (const [kk, v] of streamOf) if (kk.replace(/ /g, '') === k.replace(/ /g, '') || k.startsWith(kk + ' ')) { st = v; break; }
  return { name: titleCase(c.course).replace(/(\w)\(/g, '$1 ('), streams: st ? [...st] : [], codes: c.codes, universities: c.universities.map(titleCase) };
});
console.log('stream-listed course names', streamOf.size, 'courses without a stream', out.filter((c) => !c.streams.length).map((c) => c.name).join('; '));
fs.writeFileSync(path.join(ROOT, 'data/ugc-courses.json'), JSON.stringify(out, null, 1));
console.log('uni-codes', records.length, 'courses', out.length, 'unparsed', unparsed.length);
for (const u of unparsed) console.log('  ?', u.code, u.text);
