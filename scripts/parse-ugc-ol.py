#!/usr/bin/python3
"""UGC Student Handbook 2025/26, 'G.C.E. (Ordinary Level) Examination requirements' (printed pp. 149-150):
the O/L grades some courses demand, read by position -> data/ugc-ol.json. Grades: S (ordinary pass),
C (credit), B. '*' = a grade in EITHER Sinhala or Tamil Language & Literature is enough."""
import json, os, re, sys, fitz
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
PDF = sys.argv[1] if len(sys.argv) > 1 else os.path.join(ROOT, 'data', 'raw', 'ugc', 'handbook-2025-26-en.pdf')
doc = fitz.open(PDF)
CODE = re.compile(r'^/?\d{3}[A-Z](/\d{3}[A-Z])*/?$')
GRADE = re.compile(r'^[SCB]\*?$')
SUBJ = ['Sinhala', 'English', 'Maths', 'Science', 'Tamil']
out = []
for pi in range(len(doc)):
    text = doc[pi].get_text()
    if 'Uni-Codes' not in text or 'Sin.' not in text or 'Tam.' not in text:
        continue
    ws = doc[pi].get_text('words')
    head = {}
    for w in sorted(ws, key=lambda w: -w[1]):  # topmost wins: the footer legend repeats 'Sin.'
        if w[4] in ('Sin.', 'Eng.', 'Mat.', 'Sci.', 'Tam.'):
            head[w[4]] = (w[0] + w[2]) / 2
    hy = min(w[1] for w in ws if w[4] == 'Eng.')
    colx = [head['Sin.'], head['Eng.'], head['Mat.'], head['Sci.'], head['Tam.']]
    top = max(w[3] for w in ws if w[4] in ('Eng.', 'Mat.') and w[1] < hy + 5)
    bottom = min([w[1] for w in ws if w[4] in ('Sin.', 'Note') and w[1] > top + 5 and w[0] < 100] + [800])
    body = [w for w in ws if top < w[1] < bottom - 2 and not w[4].startswith('-')]
    codes = sorted([w for w in body if w[0] < 190 and CODE.match(w[4].strip('/') + ('/' if w[4].endswith('/') else ''))], key=lambda w: w[1])
    rows = []
    for w in codes:  # a code cell can wrap onto a second line
        if rows and (abs((w[1] + w[3]) / 2 - rows[-1]['ys'][-1]) < 3 or rows[-1]['codes'].endswith('/') or w[4].startswith('/')):
            rows[-1]['codes'] += w[4]; rows[-1]['y1'] = w[3]; rows[-1]['ys'].append((w[1] + w[3]) / 2)
        else:
            rows.append({'codes': w[4], 'y1': w[3], 'ys': [(w[1] + w[3]) / 2], 'name': [], 'grades': {}})
    for r in rows:
        r['yc'] = sum(r['ys']) / len(r['ys'])
    for w in body:
        x, y = (w[0] + w[2]) / 2, (w[1] + w[3]) / 2
        if not rows:
            break
        r = min(rows, key=lambda r: abs(r['yc'] - y))
        if abs(r['yc'] - y) > 16:
            continue
        if 190 <= w[0] < colx[0] - 20:
            r['name'].append((w[1], w[0], w[4]))
        elif w[0] >= colx[0] - 20 and GRADE.match(w[4]):
            i = min(range(5), key=lambda i: abs(colx[i] - x))
            r['grades'][SUBJ[i]] = w[4]
    for r in rows:
        name = ' '.join(t for _, _, t in sorted(r['name']))
        g = r['grades']
        either = any(v.endswith('*') for v in g.values())
        out.append({'codes': [c for c in re.split(r'\s*/\s*', r['codes']) if c], 'course': re.sub(r'\s*\(See Note 1\)', '', name),
                    'grades': {k: v.rstrip('*') for k, v in g.items()}, 'sinhalaOrTamil': either, 'page': pi + 1})
json.dump({'source': 'UGC Student Handbook 2025/2026, G.C.E. (Ordinary Level) Examination requirements, pp. 149-150',
           'grades': 'S = ordinary pass, C = credit, B = very good pass', 'rows': out},
          open(os.path.join(ROOT, 'data', 'ugc-ol.json'), 'w', encoding='utf-8'), indent=1)
print(len(out), 'rows')
for r in out:
    print(' ', '/'.join(r['codes']).ljust(22), r['course'][:40].ljust(40), r['grades'], '(Sinhala or Tamil)' if r['sinhalaOrTamil'] else '')
