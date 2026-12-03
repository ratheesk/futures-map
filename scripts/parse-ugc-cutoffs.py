#!/usr/bin/python3
"""UGC Student Handbook 2025/26, Section 9: minimum Z-scores for 2024/25 admission, per course,
university and district -> data/ugc-cutoffs.json. The tables are printed rotated, so each value is
matched to its course column and district row by position (PyMuPDF). Run: python scripts/parse-ugc-cutoffs.py"""
import json, os, re, sys, fitz
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
PDF = sys.argv[1] if len(sys.argv) > 1 else os.path.join(ROOT, 'data', 'raw', 'ugc', 'handbook-2025-26-en.pdf')
DISTRICTS = ['COLOMBO', 'GAMPAHA', 'KALUTARA', 'MATALE', 'KANDY', 'NUWARA ELIYA', 'GALLE', 'MATARA', 'HAMBANTOTA', 'JAFFNA',
             'KILINOCHCHI', 'MANNAR', 'MULLAITIVU', 'VAVUNIYA', 'TRINCOMALEE', 'BATTICALOA', 'AMPARA', 'PUTTALAM', 'KURUNEGALA',
             'ANURADHAPURA', 'POLONNARUWA', 'BADULLA', 'MONARAGALA', 'KEGALLE', 'RATNAPURA']
UNI = re.compile(r'\((?=University|Eastern|Rajarata|Sabaragamuwa|South Eastern|Swami|Trincomalee|Uva|Wayamba|Gampaha)')
VAL = re.compile(r'^(-?\d+\.\d+|NQC)$')
doc = fitz.open(PDF)
out, problems = [], []
for pi in range(len(doc)):
    page = doc[pi]
    if 'Minimum "Z" Scores' not in page.get_text() and 'Minimum “Z” Scores' not in page.get_text():
        continue
    heads, rows = [], []
    for b in page.get_text('dict')['blocks']:
        for l in b.get('lines', []):
            t = ' '.join(s['text'] for s in l['spans']).strip()
            if not t:
                continue
            x0, y0, x1, y1 = l['bbox']
            if l['dir'] == (-1.0, 0.0):
                heads.append((t, (y0 + y1) / 2))
            elif l['dir'] == (0.0, -1.0) and t in DISTRICTS:
                rows.append((t, (x0 + x1) / 2))
    # values word by word: one printed line can hold several cells
    vals = [(w[4], (w[0] + w[2]) / 2, (w[1] + w[3]) / 2) for w in page.get_text('words') if VAL.match(w[4]) and w[3] - w[1] > w[2] - w[0]]
    # heading lines of one column sit ~6pt apart; columns ~25pt apart
    heads.sort(key=lambda h: -h[1])
    groups = []
    for t, y in heads:
        if groups and groups[-1][-1][1] - y < 10:
            groups[-1].append((t, y))
        else:
            groups.append([(t, y)])
    cols = []
    for g in groups:
        full = re.sub(r'\s+', ' ', ' '.join(t for t, _ in g))
        m = list(UNI.finditer(full))
        k = m[-1].start() if m else len(full)
        cols.append({'course': full[:k].strip(), 'uni': full[k:].strip(), 'yc': sum(y for _, y in g) / len(g)})
    for tok, x, y in vals:
        r = min(rows, key=lambda r: abs(r[1] - x)) if rows else None
        c = min(cols, key=lambda c: abs(c['yc'] - y)) if cols else None
        if not r or not c or abs(r[1] - x) > 5 or abs(c['yc'] - y) > 11:
            problems.append(('unplaced', pi + 1, tok, round(x), round(y))); continue
        if r[0] in c.get('z', {}):
            problems.append(('duplicate cell', pi + 1, c['course'], r[0])); continue
        c.setdefault('z', {})[r[0]] = None if tok == 'NQC' else float(tok)
    for c in cols:
        name = c['course']
        uni = c['uni'].strip('() ').replace('University of Jayewardenepura', 'University of Sri Jayewardenepura')
        out.append({'course': re.sub(r'\s*[*#]+\s*', ' ', name).strip(), 'university': uni,
                    'meritOnly': '*' in name + c['uni'], 'aptitude': '#' in name + c['uni'],
                    'page': pi + 1, 'z': c.get('z', {})})
json.dump({'source': 'UGC Student Handbook 2025/2026, Section 9: minimum Z-scores, admission 2024/2025 (A/L 2024, after re-scrutiny)',
           'note': 'null = NQC (no qualified candidates). A guide to demand only: cut-offs change every year.', 'columns': out},
          open(os.path.join(ROOT, 'data', 'ugc-cutoffs.json'), 'w', encoding='utf-8'), indent=1)
full = sum(1 for c in out if len(c['z']) == 25)
print(len(out), 'course columns;', full, 'with all 25 districts;', len(problems), 'problems')
for c in out:
    if len(c['z']) != 25:
        print('  short:', c['page'], c['course'], '|', c['university'], len(c['z']))
for p in problems[:15]:
    print('  ', p)
