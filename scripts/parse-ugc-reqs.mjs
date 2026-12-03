// Pull each course's entry rules out of UGC Student Handbook 2025/26 section 2.2
// (data/raw/ugc/hb.txt, pdftotext -layout) -> data/ugc-reqs.json, quoted as printed.
import fs from 'node:fs';
const lines = fs.readFileSync('data/raw/ugc/hb.txt', 'utf8').split(/\r?\n/);
const STREAM = { 1: 'arts', 2: 'commerce', 3: 'bio', 4: 'physical', 5: 'etech', 6: 'biotech', 7: 'ict', 8: 'any' };
const start = lines.findIndex((l, i) => i > 1600 && /^\s*2\.2\.1\.1 /.test(l));
const end = lines.findIndex((l, i) => i > start && /^\s*3\.1\s/.test(l));
const heads = [];
for (let i = start; i < (end > 0 ? end : lines.length); i++) {
  const m = lines[i].match(/^\s*2\.2\.(\d+)\.(\d+)\s+(.+?)\s*$/);
  if (m) heads.push({ i, stream: STREAM[m[1]], name: m[3] });
}
const junk = (l) => /ACADEMIC YEAR|UNIVERSITY GRANTS COMMISSION/.test(l);
const clean = (a) => a.filter((l) => !junk(l)).map((l) => l.trim()).filter(Boolean)
  // subject lists are printed one per line (sometimes two columns): turn them into "A, B, C"
  .map((l, i, arr) => {
    const parts = l.split(/\s{3,}/).map((x) => x.trim());
    return i + 1 < arr.length && parts.every((x) => /^[A-Z][A-Za-z&()' -]{1,40}$/.test(x) && !/^(or|and)$/i.test(x)) ? parts.join(', ') + ',' : l;
  })
  .join(' ').replace(/,(\s+(or|and|At|In|\())/g, '$1').replace(/,\s*$/, '').replace(/\s+/g, ' ').replace(/[`']/g, "'").replace(/�/g, '-').trim();
const out = [];
heads.forEach((h, k) => {
  const block = lines.slice(h.i + 1, k + 1 < heads.length ? heads[k + 1].i : end);
  const txt = block.join('\n');
  // heading may wrap onto the next line ("Course of Study in Social Work offered by the University of Peradeniya and the")
  const code = (txt.match(/Course Code\s*-\s*([0-9A-Z/ ,]+?)\)/) || [])[1];
  const intake = (txt.match(/Proposed Intake\s*-\s*(\d+)/) || [])[1];
  const duration = (txt.match(/Duration\s*:\s*([^\n]+)/) || [])[1];
  const degree = (txt.match(/Degree Programme\s*:\s*([^\n]+)/) || [])[1];
  const si = block.findIndex((l) => /Minimum eligibility|should have\s*$|should have obtained|Guidance for selection/.test(l));
  let req = null;
  if (si >= 0) {
    const stop = block.findIndex((l, j) => j > si + 1 && /Degree Programme|Available Universit|^\s*Guidance and Information|The following universities|available at the following|offered by the following|Note\s*:|^\s*\(\s*[ivx]+\s*\)\s*Degree/.test(l));
    req = clean(block.slice(si, stop > 0 ? stop : Math.min(block.length, si + 40))).replace(/^Minimum eligibility requirements for admission\s*:?\s*/i, '').replace(/^Guidance for selection of subjects for the G\.C\.E\. \(Advanced Level\) Examination:\s*/i, '');
  }
  out.push({ stream: h.stream, name: h.name.replace(/\s{2,}.*/, ''), code: code && code.trim(), intake: intake && +intake, duration: duration && duration.trim(), degree: degree && degree.trim(), req });
});
// grouped headings (Management, Management and Public Policy, ... share the rules printed under the last one)
for (let k = out.length - 2; k >= 0; k--) if (!out[k].req && out[k + 1].stream === out[k].stream) out[k].req = out[k + 1].req, out[k].shared = true;
fs.writeFileSync('data/ugc-reqs.json', JSON.stringify(out, null, 1));
console.log(out.length, 'sections;', out.filter((x) => !x.req).length, 'without rules');
out.filter((x) => !x.req).forEach((x) => console.log('  no rules:', x.stream, x.name));
