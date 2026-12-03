#!/usr/bin/python3
"""Build the World of Work data for the monitor app.

Reads the raw sources under data/raw/ and the Sri Lankan pathway files, writes app/data/*.json.

  Job titles  O*NET 31.0 job_titles (SOC)    US Dept of Labor, CC BY 4.0
              US Census 2022 occupation index (SOC)     public domain
              UK ONS SOC2020 coding index (ISCO-08)     Open Government Licence
              ESCO occupations + alternative labels (ISCO-08)   EU, CC BY 4.0
  Sri Lanka   UGC Student Handbook 2025/2026 (data/ugc-courses.json)
              TVEC / NVQ TVET Guide register (data/nvq-offerings.json, data/raw/nvq/courseName.html)
              data/sl/gov-routes.json (seed list, needs review)

Every title is placed in an ISCO-08 unit group (4 digits). SOC-coded titles get their ISCO group
from a crosswalk LEARNED FROM THE DATA: titles that appear in both a SOC source and an ISCO source
vote for the ISCO group of each SOC code. ISCO groups get a kid-facing "world" from O*NET's
specific interest areas (rank 1), voted the same way.
"""
import csv, json, re, os, sys, collections, html, math
import openpyxl

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAW = os.path.join(ROOT, 'data', 'raw')
OUT = os.path.join(ROOT, 'app', 'data')
os.makedirs(OUT, exist_ok=True)
ONET = os.path.join(RAW, 'onet', 'db_31_0_csv')

def norm(s):
    return re.sub(r'[^a-z0-9]+', ' ', str(s).lower()).strip()

SMALL = {'of', 'and', 'in', 'the', 'for', 'to', 'a', 'an', 'on', 'or', 'with', 'at', 'by'}
def display(s):
    s = re.sub(r'\s+', ' ', str(s)).strip()
    if s.lower() == s or s.upper() == s:  # all one case: title-case it
        words = s.lower().split(' ')
        s = ' '.join(w if (i and w in SMALL) else (w[:1].upper() + w[1:]) for i, w in enumerate(words))
    return s[:1].upper() + s[1:]

def csv_rows(name):
    with open(os.path.join(ONET, name), encoding='utf-8') as f:
        yield from csv.DictReader(f)

# ---------------------------------------------------------------- kid-facing worlds
WORLDS = [
    ('make', 'Machines & Making', '🔧', ['Mechanics/Electronics', 'Construction/Woodwork', 'Physical/Manual Labor']),
    ('tech', 'Engineering & Technology', '💻', ['Engineering', 'Information Technology', 'Mathematics/Statistics']),
    ('science', 'Science & Discovery', '🔬', ['Physical Science', 'Life Science', 'Social Science', 'Humanities']),
    ('health', 'Health & Care', '🩺', ['Medical Science', 'Health Care Service', 'Personal Service']),
    ('nature', 'Nature, Farms & Animals', '🌱', ['Agriculture', 'Nature/Outdoors', 'Animal Service']),
    ('art', 'Art, Design & Media', '🎨', ['Visual Arts', 'Applied Arts and Design', 'Media', 'Creative Writing']),
    ('stage', 'Music, Stage & Sport', '🎵', ['Performing Arts', 'Music', 'Athletics']),
    ('food', 'Food & Hospitality', '🍳', ['Culinary Art']),
    ('people', 'Teaching & Helping', '🤝', ['Teaching/Education', 'Social Service', 'Religious Activities', 'Professional Advising']),
    ('business', 'Business & Money', '📈', ['Business Initiatives', 'Sales', 'Marketing/Advertising', 'Finance', 'Accounting']),
    ('lead', 'Leading, Law & Offices', '🏛️', ['Management/Administration', 'Public Speaking', 'Politics', 'Law', 'Human Resources', 'Office Work']),
    ('move', 'Transport & Safety', '🚦', ['Transportation/Machine Operation', 'Protective Service']),
]
AREA_TO_WORLD = {a: w[0] for w in WORLDS for a in w[3]}

# Fallback by ISCO sub-major group (2 digits) when no vote is available.
ISCO2_WORLD = {
    '01': 'move', '02': 'move', '03': 'move', '11': 'lead', '12': 'business', '13': 'lead', '14': 'food',
    '21': 'tech', '22': 'health', '23': 'people', '24': 'business', '25': 'tech', '26': 'lead',
    '31': 'tech', '32': 'health', '33': 'business', '34': 'people', '35': 'tech', '41': 'lead',
    '42': 'business', '43': 'lead', '44': 'lead', '51': 'food', '52': 'business', '53': 'people',
    '54': 'move', '61': 'nature', '62': 'nature', '63': 'nature', '71': 'make', '72': 'make',
    '73': 'make', '74': 'make', '75': 'make', '81': 'make', '82': 'make', '83': 'move', '91': 'people',
    '92': 'nature', '93': 'make', '94': 'food', '95': 'business', '96': 'make',
}
# World by ISCO minor group (3 digits), then unit-group (4 digit) overrides. Curated by hand, because
# the O*NET interest vote put cooks under machines and waiters under health.
ISCO3_WORLD = {
    '011': 'move', '021': 'move', '031': 'move',
    '111': 'lead', '112': 'lead', '121': 'business', '122': 'business', '131': 'nature', '132': 'make',
    '133': 'tech', '134': 'lead', '141': 'food', '142': 'business', '143': 'lead',
    '211': 'science', '212': 'tech', '213': 'science', '214': 'tech', '215': 'tech', '216': 'tech',
    '221': 'health', '222': 'health', '223': 'health', '224': 'health', '225': 'nature', '226': 'health',
    '231': 'people', '232': 'people', '233': 'people', '234': 'people', '235': 'people',
    '241': 'business', '242': 'lead', '243': 'business', '251': 'tech', '252': 'tech',
    '261': 'lead', '262': 'science', '263': 'people', '264': 'art', '265': 'stage',
    '311': 'tech', '312': 'make', '313': 'make', '314': 'science', '315': 'move',
    '321': 'health', '322': 'health', '323': 'health', '324': 'nature', '325': 'health',
    '331': 'business', '332': 'business', '333': 'business', '334': 'lead', '335': 'lead',
    '341': 'people', '342': 'stage', '343': 'art', '351': 'tech', '352': 'tech',
    '411': 'lead', '412': 'lead', '413': 'lead', '421': 'business', '422': 'lead', '431': 'business',
    '432': 'lead', '441': 'lead',
    '511': 'move', '512': 'food', '513': 'food', '514': 'art', '515': 'people', '516': 'people',
    '521': 'business', '522': 'business', '523': 'business', '524': 'business',
    '531': 'people', '532': 'health', '541': 'move',
    '611': 'nature', '612': 'nature', '613': 'nature', '621': 'nature', '622': 'nature', '631': 'nature',
    '632': 'nature', '633': 'nature', '634': 'nature',
    '711': 'make', '712': 'make', '713': 'make', '721': 'make', '722': 'make', '723': 'make',
    '731': 'art', '732': 'make', '741': 'make', '742': 'make', '751': 'food', '752': 'make',
    '753': 'art', '754': 'make',
    '811': 'make', '812': 'make', '813': 'make', '814': 'make', '815': 'make', '816': 'food',
    '817': 'make', '818': 'make', '821': 'make', '831': 'move', '832': 'move', '833': 'move',
    '834': 'move', '835': 'move',
    '911': 'people', '912': 'people', '921': 'nature', '931': 'make', '932': 'make', '933': 'move',
    '941': 'food', '951': 'business', '952': 'business', '961': 'make', '962': 'make',
}
ISCO4_WORLD = {
    '1341': 'people', '1342': 'health', '1343': 'health', '1344': 'people', '1345': 'people', '1346': 'business',
    '1431': 'stage', '2132': 'nature', '2133': 'nature', '2163': 'art', '2166': 'art', '2421': 'business',
    '2424': 'people', '2622': 'people', '2631': 'business', '2632': 'science', '2633': 'science',
    '2651': 'art', '2656': 'art', '3111': 'science', '3142': 'nature', '3143': 'nature', '3355': 'move',
    '3411': 'lead', '3434': 'food', '4211': 'business', '4221': 'business', '4222': 'business',
    '4224': 'food', '4311': 'business', '4312': 'business', '5113': 'people', '5164': 'nature',
    '5165': 'move', '7311': 'make', '8341': 'nature',
}
def world_of(isco):
    return ISCO4_WORLD.get(isco) or ISCO3_WORLD.get(isco[:3]) or ISCO2_WORLD.get(isco[:2], 'make')

# Sri Lankan route tier by ISCO major group (ILO skill levels, put in Sri Lankan terms).
TIERS = {
    'start': 'Start working and learn on the job',
    'nvq': 'O/L, then an NVQ course (Level 3 to 4)',
    'diploma': 'A/L, then a diploma, HND or NVQ Level 5 to 6',
    'degree': 'A/L, then a university degree',
    'senior': 'A degree, then years of experience',
}
MAJOR_TIER = {'0': 'nvq', '1': 'senior', '2': 'degree', '3': 'diploma', '4': 'nvq', '5': 'nvq', '6': 'nvq',
              '7': 'nvq', '8': 'nvq', '9': 'start'}

# ---------------------------------------------------------------- ISCO-08 names (ONS workbook)
print('reading ONS index ...', flush=True)
wb = openpyxl.load_workbook(os.path.join(RAW, 'ons', 'soc2020-index.xlsx'), read_only=True)
isco_name = {}
for row in wb['ISCO-08 framework'].iter_rows(values_only=True):
    if row[1] is None or row[2] is None:
        continue
    code = str(row[1]).strip()
    if re.fullmatch(r'\d{4}', code):
        isco_name[code] = str(row[2]).strip()
ons_rows = []
for i, row in enumerate(wb['SOC2020 coding index'].iter_rows(values_only=True)):
    if i == 0:
        continue
    title, isco = row[21], row[12]
    if title and isco and re.fullmatch(r'\d{4}', str(isco).strip()):
        ons_rows.append((str(title), str(isco).strip()))
NEC = lambda isco: 'not elsewhere' in isco_name.get(isco, '').lower()
print('  ISCO unit groups', len(isco_name), ' ONS titles', len(ons_rows))

# ---------------------------------------------------------------- ESCO
esco = json.load(open(os.path.join(RAW, 'esco', 'occupations.json'), encoding='utf-8'))
esco_rows, isco_desc, title_desc = [], {}, {}  # title_desc: a title's OWN occupation description
for o in esco:
    isco = (o.get('code') or '')[:4]
    if not re.fullmatch(r'\d{4}', isco):
        continue
    for t in [o['title']] + o['alt']:
        esco_rows.append((t, isco))
        if o['description']:
            title_desc.setdefault(norm(t), o['description'])
    if isco not in isco_desc and o['description']:
        isco_desc[isco] = o['description']
print('  ESCO occupations', len(esco), ' labels', len(esco_rows))

# ---------------------------------------------------------------- SOC sources
onet_rows = [(r['Job Title'], r['O*NET-SOC Code']) for r in csv_rows('job_titles.csv')]
onet_titles = {r['O*NET-SOC Code']: r['Title'] for r in csv_rows('occupation_data.csv')}
onet_desc = {r['O*NET-SOC Code']: r['Description'] for r in csv_rows('occupation_data.csv')}
for code, t in onet_titles.items():
    onet_rows.append((t, code))
for t, code in onet_rows:
    title_desc.setdefault(norm(t), onet_desc.get(code, ''))
census_rows = []
# 2022 index first; the 2019 index adds titles the 2022 edition dropped. Both: title in col 0, SOC in col 3.
# (The ACS write-ins file is NOT used: free text, half of it task descriptions.)
for fname in ('occ-index-2022.xlsx', 'Alphabetical-Index-of-Occupations-December-2019_Final.xlsx'):
    wb2 = openpyxl.load_workbook(os.path.join(RAW, 'census', fname), read_only=True)
    for i, row in enumerate(wb2.worksheets[0].iter_rows(values_only=True)):
        if i < 6 or not row[0] or not row[3]:
            continue
        soc = str(row[3]).strip()
        if re.fullmatch(r'\d\d-\d{4}', soc):
            census_rows.append((str(row[0]), soc))
print('  O*NET titles', len(onet_rows), ' Census titles', len(census_rows))

# O*NET world per SOC6 (rank-1 specific interest area, majority over detailed codes)
soc6_world = collections.defaultdict(collections.Counter)
onet_world = {}
for r in csv_rows('specific_interest_areas.csv'):
    if r['Scale ID'] == 'DS' and float(r['Data Value']) == 1.0 and r['Element Name'] in AREA_TO_WORLD:
        w = AREA_TO_WORLD[r['Element Name']]
        onet_world[r['O*NET-SOC Code']] = w
        soc6_world[r['O*NET-SOC Code'][:7]][w] += 1
soc6_desc = {}
for code, d in onet_desc.items():
    soc6_desc.setdefault(code[:7], (onet_titles[code], d))

# ---------------------------------------------------------------- learned SOC6 -> ISCO4 crosswalk
isco_by_title = collections.defaultdict(collections.Counter)
for t, isco in ons_rows + esco_rows:
    isco_by_title[norm(t)][isco] += 1
soc_votes = collections.defaultdict(collections.Counter)
for t, soc in onet_rows + census_rows:
    soc6 = soc[:7]
    for isco, n in isco_by_title.get(norm(t), {}).items():
        soc_votes[soc6][isco] += n
soc_to_isco = {s: c.most_common(1)[0][0] for s, c in soc_votes.items() if c}
all_soc6 = {s[:7] for _, s in onet_rows + census_rows}
print('  SOC6 codes', len(all_soc6), ' mapped to ISCO by shared titles', len(soc_to_isco))
# SOC6 with no shared title: borrow the mapping of the nearest sibling (same SOC5, then SOC4)
def soc_fallback(soc6):
    for k in (6, 5, 4):
        sib = collections.Counter(v for s, v in soc_to_isco.items() if s[:k] == soc6[:k])
        if sib:
            return sib.most_common(1)[0][0]
    return None

# ---------------------------------------------------------------- merge all titles
# Shown to school students at an exhibition: leave out the sex industry, drug dealing, gambling,
# cannabis (illegal in Sri Lanka) and fortune telling. Industrial titles ("asbestos stripper") stay.
NOT_FOR_SCHOOLS = re.compile(
    r"\b(sex worker|pimp|gigolo|escort agency|erotic|nude|striptease|strip club|exotic dancer|lap danc\w*|"
    r"massage parlou?r|brothel|madam|drug dealer|bookie|bookmaker\w*|bet taker|betting|gambl\w*|casino|croupier|baccarat|blackjack|"
    r"poker|roulette|slot machine|wheel of fortune|cannabis|marijuana|budtender|psychic|fortune teller|medium|clairvoyant|astrolog\w*|tarot)\b", re.I)
titles = {}  # norm -> [display, isco, source]
def add(t, isco, src):
    t = str(t).split(chr(92))[0]  # Census qualifiers after a backslash: "Swamper<bs> any not listed" -> "Swamper"
    t = re.sub(r'\s+', ' ', t).strip(' ,-')
    if not t or len(t) < 3 or len(t) > 70:
        return
    if re.search(r'\b(n\.?e\.?c|nec|exc\.?|except|see also)\b', t, re.I):
        return
    if NOT_FOR_SCHOOLS.search(t):
        return
    k = norm(t)
    if not k or k in titles:
        return
    titles[k] = [display(t), isco, src]

for t, isco in esco_rows:
    add(t, isco, 'esco')
for t, isco in ons_rows:
    add(t, isco, 'ons')
unmapped = 0
for rows, src in ((onet_rows, 'onet'), (census_rows, 'census')):
    for t, soc in rows:
        isco = soc_to_isco.get(soc[:7]) or soc_fallback(soc[:7])
        if not isco:
            unmapped += 1
            continue
        add(t, isco, src)
# Canada NOC 2021 V1.0 "All examples" + "Illustrative example(s)" (Statistics Canada, Open Government
# Licence - Canada). NOC unit groups get ISCO groups by the same shared-title vote, using every title
# already merged (which now all carry ISCO).
noc_rows = []
with open(os.path.join(RAW, 'noc', 'elements.csv'), encoding='utf-8-sig', errors='replace') as f:
    for r in csv.DictReader(f):
        if r['Element Type Label English'] in ('All examples', 'Illustrative example(s)'):
            noc_rows.append((r['Element Description English'].strip(), r['Code - NOC 2021 V1.0'].strip()))
noc_votes = collections.defaultdict(collections.Counter)
for t, noc in noc_rows:
    hit = titles.get(norm(t))
    if hit:
        noc_votes[noc][hit[1]] += 1
noc_to_isco = {n: c.most_common(1)[0][0] for n, c in noc_votes.items()}
for t, noc in noc_rows:
    isco = noc_to_isco.get(noc)
    if isco:
        add(t, isco, 'noc')
print('  NOC titles', len(noc_rows), ' NOC groups mapped', len(noc_to_isco), '/', len({n for _, n in noc_rows}), ' merged now', len(titles))

# drop plural duplicates ("3d animators" when "3d animator" exists)
for k in [k for k in titles if k.endswith('s') and k[:-1] in titles]:
    del titles[k]
print('  merged unique titles', len(titles), ' (unmapped SOC rows', unmapped, ')')

# ---------------------------------------------------------------- ISCO group profile
world_votes = collections.defaultdict(collections.Counter)
for soc6, isco in soc_to_isco.items():
    for w, n in soc6_world.get(soc6, {}).items():
        world_votes[isco][w] += n
group_count = collections.Counter(v[1] for v in titles.values())
def kid_name(n):  # "Services Managers Not Elsewhere Classified" -> "Other services managers"
    m = re.match(r'(.*?)\s+Not Elsewhere Classified$', n, re.I)
    return ('Other ' + m.group(1).lower()) if m else n
groups = {}
for isco in sorted(group_count):
    w = world_of(isco)
    desc = isco_desc.get(isco)
    if not desc:
        socs = [s for s, i in soc_to_isco.items() if i == isco and s in soc6_desc]
        desc = soc6_desc[socs[0]][1] if socs else ''
    groups[isco] = {
        'code': isco,
        'name': kid_name(isco_name.get(isco, 'Occupation group ' + isco)),
        'catchall': NEC(isco),
        'world': w,
        'tier': MAJOR_TIER[isco[0]],
        'desc': '',  # group-level text dropped: one occupation's description misdescribed the rest
        'count': group_count[isco],
        'ugc': [], 'nvq': [], 'gov': [],
    }

# ---------------------------------------------------------------- Sri Lankan routes
# A title-token index for linking course names to ISCO groups.
token_index = collections.defaultdict(set)
for k, (_, isco, _) in titles.items():
    for tok in set(k.split()):
        if len(tok) > 2:
            token_index[tok].add(k)
STOP = {'and', 'the', 'for', 'with', 'technology', 'management', 'studies', 'science', 'sciences', 'technician',
        'assistant', 'level', 'course', 'national', 'certificate', 'basic', 'advanced', 'skills', 'applied',
        'honours', 'general', 'information', 'systems', 'system', 'operations', 'operator', 'practices'}
GENERIC = STOP | {'officer', 'worker', 'supervisor', 'manager', 'team', 'member', 'multitasker', 'associate',
                  'professional', 'specialist', 'trainee', 'senior', 'junior', 'head', 'chief'}
N_TITLES = len(titles)
def idf(tok):
    return math.log(N_TITLES / (1 + len(token_index.get(tok, ()))))
def link_isco(name, top=2):
    """ISCO groups for a course or route name.
    The HEAD word (last meaningful word before any bracket: 'mechanic' in 'Three Wheeler Mechanic')
    must appear in a title; titles then score by the rarity (idf) of the other words they share.
    The best-scoring titles vote for groups; a second group must reach half the first's votes.
    Catch-all 'Not Elsewhere Classified' groups are used only when nothing else matches."""
    base = re.sub(r'\(.*?\)', ' ', name)
    toks = [t for t in norm(name).split() if len(t) > 2]
    if not toks:
        return []
    exact = titles.get(norm(name)) or titles.get(norm(base))
    if exact:
        return [exact[1]]
    heads = [t for t in norm(base).split() if len(t) > 2 and t not in GENERIC] or             [t for t in toks if t not in GENERIC] or toks
    head = heads[-1]
    cand = token_index.get(head, set()) or token_index.get(head.rstrip('s'), set())
    if not cand:  # head word unknown (e.g. a brand-new trade): use the rarest known word instead
        known = [t for t in toks if t in token_index]
        if not known:
            return []
        head = max(known, key=idf)
        cand = token_index[head]
    want = set(toks) - {head}
    scored = []
    for k in cand:
        tk = set(k.split())
        sc = sum(idf(t) for t in want & tk) - 0.15 * len(tk - want - {head})  # prefer short, close titles
        scored.append((sc, k))
    scored.sort(reverse=True)
    best = scored[0][0]
    votes = collections.Counter()
    for sc, k in scored:
        if sc < best - 1.0:
            break
        votes[titles[k][1]] += 1
    ranked = [g for g, _ in votes.most_common() if not NEC(g)] or [g for g, _ in votes.most_common()]
    out = ranked[:1]
    for g in ranked[1:top]:
        if votes[g] >= 0.5 * votes[out[0]]:
            out.append(g)
    return out

# University courses: names like "Arts" or "Management" link badly by words, so they get curated groups.
# Ordered, FIRST match wins (a union let "ict" inside "conflict" send Peace Studies to software jobs).
UGC_ISCO = [
    (r'^medicine$', ['2211', '2212']), (r'ayurveda|unani|siddha', ['2230']), (r'dental', ['2261']), (r'veterinary', ['2250']),
    (r'nursing', ['2221']), (r'pharmacy', ['2262']), (r'medical laboratory', ['3212', '2131']),
    (r'radiography|medical imaging', ['3211']), (r'physiotherapy', ['2264']), (r'speech and hearing', ['2266']),
    (r'occupational therapy', ['2269']), (r'optometry', ['2267']), (r'health promotion', ['2263']),
    (r'sports science|physical education|^sports', ['3422', '2330']), (r'primary education', ['2341']),
    (r'teaching english|tesl|english language|translation|linguistics', ['2643', '2330']),
    (r'peace and conflict|social work', ['2635', '3412']), (r'islamic|arabic', ['2636', '2643']),
    (r'^law$', ['2611']), (r'public policy', ['2422', '1112']),
    (r'geographical information', ['2165', '3118']), (r'surveying science', ['2165', '3112']), (r'quantity surveying', ['2149']),
    (r'urban informatics|urban bio', ['2164', '2133']), (r'landscape architecture', ['2162']), (r'^architecture', ['2161']),
    (r'fashion design', ['2163', '7532']), (r'^design$|art & design|visual & technological', ['2163', '2166', '2651']),
    (r'facilities management', ['1219', '3123']), (r'real estate', ['3334', '2412']), (r'project management', ['1219', '1323']),
    (r'accounting information', ['2411', '2511']), (r'banking and insurance', ['3312', '3321', '2412']),
    (r'financial (engineering|economics|mathematics)|statistics|mathematical finance', ['2120', '2413', '2631']),
    (r'human resource', ['2423', '1212']), (r'entrepreneurship', ['1219', '1120']),
    (r'business information systems|management and information technology|information technology & management', ['2511', '2512', '1330']),
    (r'artificial intelligence|data science', ['2511', '2512', '2120']),
    (r'software engineering', ['2512', '2514']),
    (r'electronic and intelligent|electronics and computer', ['2152', '2512']),
    (r'computer science|information technology|\bict\b|information communication|information systems|arts-information', ['2512', '2511', '2514', '2522']),
    (r'transport management|engineering \(tm\)', ['1324', '2141']), (r'engineering technology', ['3112', '3113', '3115']),
    (r'^engineering', ['2141', '2142', '2144', '2151', '2152']),
    (r'mineral', ['2146', '2114']), (r'polymer', ['2145', '3116']), (r'applied chemistry', ['2113', '3111']),
    (r'physical science|science and technology|applied sciences \(physical', ['2111', '2113', '2120']),
    (r'biochemistry|molecular', ['2131', '2113']), (r'biological science|applied sciences \(biological', ['2131', '2133']),
    (r'environmental|green technology', ['2133', '2143']),
    (r'fisheries|marine|aquatic|animal science', ['2132', '6221', '2131']), (r'animal production', ['2132', '6121', '7514']),
    (r'food business', ['1420', '2145']), (r'food', ['2145', '3139', '7514']),
    (r'plantation|export agriculture|agricultural|agribusiness|^agriculture$', ['2132', '6111', '1311']),
    (r'biosystems', ['3142', '2132']),
    (r'hospitality|tourism', ['1411', '1412', '4221']),
    (r'creative music|^music', ['2652']), (r'dance', ['2653']), (r'drama|theatre|performing', ['2655', '2654']),
    (r'film|mass media|communication studies', ['2642', '2654', '2166']), (r'visual arts', ['2651']),
    (r'commerce', ['2411', '2412', '3312']), (r'management studies|^management$|business science', ['1211', '1219', '2421']),
    (r'^arts', ['2622', '2633', '2641', '2330']),
]
ugc = json.load(open(os.path.join(ROOT, 'data', 'ugc-courses.json'), encoding='utf-8'))
merged = {}
for c in ugc:  # the uni-code table splits the institute name into the course name
    if c['name'].endswith(' Swamy Vipulananda'):
        c['name'] = c['name'][:-len(' Swamy Vipulananda')]
        c['universities'] = ['Swamy Vipulananda Institute of Aesthetic Studies, Eastern University, Sri Lanka' if 'Aesthetic' in u else u for u in c['universities']]
for c in ugc:  # "Engineering Technology(ET)" and "(ET)" are one course
    k = norm(c['name'])
    if k in merged:
        m = merged[k]
        m['codes'] += c['codes']
        m['universities'] += [u for u in c['universities'] if u not in m['universities']]
        m['streams'] = sorted(set(m['streams']) | set(c['streams']))
        m['offers'] += [p for p in zip(c['codes'], c['universities']) if p[0] not in {q[0] for q in m['offers']}]
    else:
        merged[k] = dict(c)
        merged[k]['offers'] = list(zip(c['codes'], c['universities']))  # uni-code -> university, as printed
# Entry rules quoted from handbook section 2.2 (scripts/parse-ugc-reqs.mjs)
UGC_REQS = json.load(open(os.path.join(ROOT, 'data', 'ugc-reqs.json'), encoding='utf-8'))
_un = lambda t: re.sub(r'[^a-z0-9]', '', re.sub(r'\(new\)', '', t.lower()))
def ugc_rules_for(name):
    n = _un(name)
    hit = [r for r in UGC_REQS if _un(r['name']) == n]
    return hit or [r for r in UGC_REQS if len(n) > 12 and _un(r['name']).startswith(n)]
# Handbook p.151, "Requirement to pass the practical/ aptitude test"
APTITUDE = [r'mass media', r'performing arts', r'^architecture', r'^design$', r'fashion design', r'^music', r'^dance',
            r'art & design', r'drama', r'visual & technological', r'physical education', r'sports science', r'^visual arts',
            r'landscape architecture', r'film & television']
# Handbook Section 9: 2024/25 minimum Z-scores per course, university and district (scripts/parse-ugc-cutoffs.py)
# and the O/L grade table, pp. 149-150 (scripts/parse-ugc-ol.py). Joined on course name + university / uni-code.
CUTOFFS = json.load(open(os.path.join(ROOT, 'data', 'ugc-cutoffs.json'), encoding='utf-8'))['columns']
OLREQ = {code: r for r in json.load(open(os.path.join(ROOT, 'data', 'ugc-ol.json'), encoding='utf-8'))['rows'] for code in r['codes']}
def _cn(s):
    s = s.lower()
    s = re.sub(r'\[.*?\]|\((bio science|other) stream\)', '', s)
    s = re.sub(r'\s-\s[ab](\s|$)', ' ', s).replace('&', 'and').replace('agri business', 'agribusiness')
    s = re.sub(r'bio\.?\s*sc\.?|biological sc\.?(ience)?', 'bio', s)
    s = re.sub(r'phy\.?\s*sc\.?|physical sc\.?(ience)?(?=\))', 'phy', s)
    return re.sub(r'[^a-z0-9]', '', s)
def _uni(s):
    s = s.lower()
    if 'vipulananda' in s: return 'svias'
    if 'palee' in s: return 'sripalee'
    return re.sub(r'[^a-z0-9]', '', s)
STREAM_TAG = {'arts stream': 'arts', 'commerce stream': 'commerce', 'bio science stream': 'bio', 'biological / physical science stream': 'science',
              'other stream': 'other', 'any subject combination': 'any'}
def cutoffs_for(name, uni):
    """[{label, z{District: float|None}, meritOnly}] - several when a course is split by stream (e.g. Arts (SAB) - A / - B)."""
    out = []
    for col in CUTOFFS:
        if _cn(col['course']) == _cn(name) and _uni(col['university']) == _uni(uni):
            tag = re.search(r'\[(.*?)\]|\(((?:bio science|other) stream)\)', col['course'], re.I)
            label = (tag.group(1) or tag.group(2)) if tag else ''
            out.append({'label': STREAM_TAG.get(label.lower(), label), 'meritOnly': col['meritOnly'],
                        'z': {d.title(): v for d, v in col['z'].items()}})
    return out
ugc_out = []
for i, c in enumerate(merged.values()):
    low = c['name'].lower()
    isco = []
    for pat, codes in UGC_ISCO:
        if re.search(pat, low):
            isco = list(codes)
            break
    if not isco:
        isco = link_isco(c['name'])
    isco = [x for x in isco if x in groups]
    cid = 'u%d' % i
    rules = [{k: r.get(k) for k in ('stream', 'req', 'duration', 'intake', 'code')} for r in ugc_rules_for(c['name'])]
    offers = [{'code': code, 'university': uni, 'cutoffs': cutoffs_for(c['name'], uni)} for code, uni in c['offers']]
    ol = next((OLREQ[o['code']] for o in offers if o['code'] in OLREQ), None)
    ugc_out.append({'id': cid, 'name': c['name'], 'streams': c['streams'], 'universities': c['universities'], 'isco': isco,
                    'rules': rules, 'aptitude': any(re.search(p, low) for p in APTITUDE), 'offers': offers,
                    'ol': {'grades': ol['grades'], 'sinhalaOrTamil': ol['sinhalaOrTamil']} if ol else None})
    for x in isco:
        groups[x]['ugc'].append(cid)

# NVQ courses: ordered rules, FIRST match wins; unmatched names fall back to link_isco().
NVQ_ISCO = [
    (r'drone|unmanned', ['3153', '3155']), (r'aero|airframe|aircraft', ['7232', '3115']),
    (r'agricultural machinery|farm machinery', ['7233']),
    (r'cinnamon|plantation|field officer \(tea\)|tea\b', ['6114', '3142']),
    (r'tissue culture|laboratory assistant|research and production', ['3141', '3142']),
    (r'medical laboratory|phlebotom', ['3212']), (r'pharmacy', ['3213']),
    (r'dental surgery nurse', ['3251']), (r'dental', ['3214']), (r'optician|optometr', ['3254', '2267']),
    (r'nurse assistant|health care and supportive|care ?giver \(elder\)|caregiver \(elder\)', ['5321', '5322']),
    (r'child care|child caregiver|care giver', ['5311']), (r'^nursing', ['3221', '2221']),
    (r'psycholog', ['2634', '2635']), (r'ayurveda massage|spa|sport masseur', ['3255', '5142']),
    (r'early childhood|pre-?school', ['2342', '5311']),
    (r'fitness|sports trainer|sports science|yoga', ['3423', '3422']), (r'lifeguard', ['5419']),
    (r'fireman', ['5411']), (r'occupational (health|safety)', ['3257', '2263']),
    (r'aquaculture|sea food|fisheries', ['6221', '7511']), (r'floating.*vessel|marine engine|marine fitter|outboard|boat building', ['7233', '7115']),
    (r'scuba', ['7541']), (r'maritime|logistics|store keeper', ['4321', '1324']),
    (r'livestock|dairy', ['6121', '3142']), (r'bee keeper', ['6123']), (r'forestry', ['6210', '3143']),
    (r'floricult|landscap|plant nursery', ['6113', '3142']), (r'farm officer|field assistant \(agri|agricultural production|plantation crop', ['3142', '6111']),
    (r'irrigation', ['3112', '6111']),
    (r'automobile air|hvacr|refrigeration|air.?condition', ['7127']),
    (r'automobile electric', ['7412']), (r'automobile painter|automotive refinisher', ['7132']),
    (r'automobile tinker', ['7213']), (r'automotive detailer', ['9122']),
    (r'automobile techno commercial|sales representative', ['3322', '5223']),
    (r'motorcycle|three wheeler|automobile|heavy vehicle maintenance', ['7231']),
    (r'heavy vehicle operator|construction equipment operator', ['8342', '8332']),
    (r'construction equipment', ['7233']), (r'diesel generator', ['7233', '7412']),
    (r'driver', ['8322', '8332']), (r'transport supervisor', ['4323', '1324']),
    (r'elevator', ['7412']), (r'linesman', ['7413']), (r'electric (machine|motor) winder', ['7412']),
    (r'solar|wind power|renewable', ['7411', '3113']), (r'electrician|electrical technology|building services', ['7411', '3113']),
    (r'electrical appliance|electronic appliances|radio, tv', ['7421', '7412']),
    (r'telecommunication', ['7422', '3522']), (r'audio technician', ['3521']),
    (r'mechatronic|automation|robotic|pneumatic|fluid power|industrial electronic', ['3114', '7421', '3115']),
    (r'electronic technology', ['3114', '7421']), (r'computer numerically|machinist|cnc', ['7223']),
    (r'computer hardware|computer network|information and communication technology technician', ['3512', '3513']),
    (r'cyber security', ['2529']), (r'full stack|software|web developer', ['2512', '2513']),
    (r'information and communication technology', ['3512', '2512']),
    (r'graphic designer|multimedia', ['2166']), (r'television|electronic media|digital media', ['3521', '2654']),
    (r'journalis', ['2642']), (r'screen printer|offset machine', ['7322']),
    (r'aluminium|fabricator|welder|welding|blaster', ['7212', '7213', '7214']),
    (r'foundry', ['7211', '8121']), (r'fitter|millwright|multi skill', ['7233', '7126']),
    (r'plumber', ['7126']), (r'bar bender|rigger', ['7214', '7215']), (r'tiler', ['7122']),
    (r'masonry|construction craftsman', ['7112']), (r'construction site supervisor|construction technology', ['3123', '3112']),
    (r'quantity surveying', ['2149', '3112']), (r'survey field', ['3112', '2165']), (r'draught|drafting', ['3118']),
    (r'interior decorator', ['3432']), (r'wood carving', ['7317']), (r'wood craftsman \(furniture\)|upholster', ['7522', '7534']),
    (r'wood craftsman', ['7115']), (r'polymer|tire building|dry rubber', ['8141', '3116']),
    (r'industrial sewing machine (mechanic|technician)', ['7233']), (r'sewing|production supervisor', ['8153', '3122']),
    (r'quality assurance', ['3122', '7543']), (r'apparel|textile|fashion design|pattern maker', ['7532', '2163']),
    (r'tailor', ['7531']), (r'handloom', ['7318']), (r'batik', ['7318', '2651']), (r'footwear', ['7536']),
    (r'jewellery|lapidar|gemmolog|stone setter', ['7313']),
    (r'manual soldering|manufacturing assistant|production technology|industrial engineering', ['8212', '2141', '3122']),
    (r'material recovery|solid waste', ['9612', '3122']),
    (r'cook|kitchen|cookery', ['5120', '3434']), (r'baker|cake', ['7512']), (r'barista|bartender', ['5132']),
    (r'fruit & vegetable|food technology', ['7514', '3139']), (r'food (&|and) beverage|quick service', ['5131', '9411']),
    (r'room attendant|housekeep', ['9112', '5151']), (r'receptionist|guest relation|customer services', ['4224', '4226', '4222']),
    (r'hotel|hospitality', ['1411', '4224']), (r'tour guide', ['5113']), (r'travel and tour', ['4221', '1439']),
    (r'event management', ['3332']), (r'hair dresser|beautician|cosmetology|bridal|make-up', ['5141', '5142']),
    (r'actor', ['2655']), (r'dancer|dance and drumming', ['2653']), (r'music', ['2652']), (r'artist \(painting\)', ['2651']),
    (r'accounting|business associate', ['3313', '4311']), (r'clerk|secretary', ['4110', '3343']),
    (r'human resource|industrial relations', ['2423', '3333']), (r'teaching english', ['2353', '2330']),
    (r'vocational and technical training', ['2320']),
]
def nvq_isco(name):
    low = name.lower()
    for pat, codes in NVQ_ISCO:
        if re.search(pat, low):
            return codes
    return link_isco(name)

# NVQ courses (TVEC register): name, sector, levels, districts.
off = json.load(open(os.path.join(ROOT, 'data', 'nvq-offerings.json'), encoding='utf-8'))
names_html = open(os.path.join(RAW, 'nvq', 'courseName.html'), encoding='utf-8', errors='replace').read()
all_names = [html.unescape(m).strip() for m in re.findall(r'<option[^>]*>([^<]+)', names_html)]
nvq = {}
for n in all_names:
    if n:
        nvq.setdefault(norm(n), {'name': re.sub(r'\s+', ' ', n), 'sector': '', 'levels': set(), 'districts': collections.Counter(), 'centres': set()})
for o in off:
    k = norm(o['course'])
    e = nvq.setdefault(k, {'name': o['course'].strip(), 'sector': '', 'levels': set(), 'districts': collections.Counter(), 'centres': set()})
    e['sector'] = re.sub(r'^\([A-Z]+\)\s*', '', o['sector']).strip()
    if re.fullmatch(r'L\d', o['level']):
        e['levels'].add(int(o['level'][1]))
    e['districts'][o['district']] += 1
    e['centres'].add(o['centre'])
    e.setdefault('entry', collections.Counter())[o['entry']] += 1
    e.setdefault('offers', []).append(o)
# Centre phone/type and NCS unit titles from an imported provider file (scripts/import-nvq-providers.mjs).
# Only centres and courses in TODAY's register are shown; the import only adds detail to them.
PROV = json.load(open(os.path.join(ROOT, 'data', 'nvq-providers.json'), encoding='utf-8')) if os.path.exists(os.path.join(ROOT, 'data', 'nvq-providers.json')) else {'centres': {}, 'courseNcs': {}, 'ncs': {}}
_pn = lambda t: re.sub(r'[^a-z0-9]', '', t.lower())
centre_out, centre_idx = [], {}
def centre_id(o):
    k = o['regNo'] or o['centre']
    if k not in centre_idx:
        pv = PROV['centres'].get(o['regNo'], {})
        centre_idx[k] = len(centre_out)
        centre_out.append({'name': o['centre'], 'district': o['district'], 'type': o['providerType'] or pv.get('type'), 'phone': pv.get('phone')})
    return centre_idx[k]
ENTRY_PRE = ('None', 'Upto grade 8', 'Upto grade 9', 'Upto O/L')
nvq_out = []
for i, e in enumerate(sorted(nvq.values(), key=lambda e: e['name'].lower())):
    isco = [x for x in nvq_isco(e['name']) if x in groups]
    cid = 'n%d' % i
    ent = e.get('entry', collections.Counter())
    # Lowest entry any offering accepts. "Upto O/L" = schooling up to O/L, NO pass required.
    stage = 'pre' if any(ent[x] for x in ENTRY_PRE) else 'ol' if ent['Pass O/L'] else 'al' if ent['Pass A/L'] else ''
    nvq_out.append({'id': cid, 'name': e['name'], 'sector': e['sector'], 'levels': sorted(e['levels']),
                    'districts': dict(e['districts']), 'centres': len(e['centres']), 'isco': isco,
                    'entry': {k: v for k, v in ent.items()}, 'stage': stage,
                    # [centre, level, months, medium, mode, entry] per register row
                    'offers': [[centre_id(o), o['level'], o['months'], o['medium'], o['mode'], o['entry']] for o in e.get('offers', [])],
                    'units': PROV['ncs'].get(PROV['courseNcs'].get(_pn(e['name'])), {}).get('units', [])})
    for x in isco:
        groups[x]['nvq'].append(cid)

gov = json.load(open(os.path.join(ROOT, 'data', 'sl', 'gov-routes.json'), encoding='utf-8'))
for r in gov['routes']:
    r['isco'] = [x for x in r['isco'] if x in groups]
    for x in r['isco']:
        groups[x]['gov'].append(r['id'])

STREAMS = [
    {'id': 'bio', 'name': 'Biological Science'}, {'id': 'physical', 'name': 'Physical Science'},
    {'id': 'commerce', 'name': 'Commerce'}, {'id': 'arts', 'name': 'Arts'},
    {'id': 'etech', 'name': 'Engineering Technology'}, {'id': 'biotech', 'name': 'Biosystems Technology'},
]
for s in STREAMS:
    reach = set()
    for c in ugc_out:
        if s['id'] in c['streams'] or 'any' in c['streams']:
            reach.update(c['isco'])
    s['courses'] = sum(1 for c in ugc_out if s['id'] in c['streams'] or 'any' in c['streams'])
    s['groups'] = len(reach)
    s['titles'] = sum(groups[x]['count'] for x in reach)
    own = set()  # through courses listed for THIS stream only (not the open-to-any-stream list)
    for c in ugc_out:
        if s['id'] in c['streams']:
            own.update(c['isco'])
    s['ownCourses'] = sum(1 for c in ugc_out if s['id'] in c['streams'])
    s['ownTitles'] = sum(groups[x]['count'] for x in own)

# ---------------------------------------------------------------- write
items = sorted(titles.values(), key=lambda v: v[0].lower())
group_codes = sorted(groups)
gi = {c: i for i, c in enumerate(group_codes)}
src_count = collections.Counter(v[2] for v in items)
def short(d, n=330):
    d = re.sub(r'\s+', ' ', d).strip()
    if len(d) <= n:
        return d
    cut = d[:n].rsplit('. ', 1)[0]
    return (cut if len(cut) > 80 else d[:n].rsplit(' ', 1)[0]) + ('.' if not cut.endswith('.') else '')
descs, desc_i, title_d = [], {}, []
for v in items:
    d = title_desc.get(norm(v[0]), '')
    if not d:
        title_d.append(-1)
        continue
    d = short(d)
    if d not in desc_i:
        desc_i[d] = len(descs)
        descs.append(d)
    title_d.append(desc_i[d])
print('titles with their own description', sum(1 for x in title_d if x >= 0), ' unique descriptions', len(descs))
json.dump({'titles': [v[0] for v in items], 'group': [gi[v[1]] for v in items], 'desc': title_d, 'descs': descs},
          open(os.path.join(OUT, 'jobs.json'), 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
meta = {
    'total': len(items),
    'bySource': dict(src_count),
    'worlds': [{'id': w[0], 'name': w[1], 'icon': w[2],
                'count': sum(g['count'] for g in groups.values() if g['world'] == w[0])} for w in WORLDS],
    'tiers': TIERS,
    'groups': [groups[c] for c in group_codes],
    'streams': STREAMS,
    'ugc': ugc_out,
    'nvq': nvq_out,
    'gov': gov['routes'], 'centres': centre_out,
    'entryLabels': gov['entryLabels'], 'govChecked': gov.get('checked'),
    'sources': [
        {'name': 'O*NET 31.0 Database', 'by': 'US Department of Labor, Employment and Training Administration', 'licence': 'CC BY 4.0', 'url': 'https://www.onetcenter.org/database.html'},
        {'name': '2022 Census Alphabetical Index of Occupations', 'by': 'US Census Bureau', 'licence': 'Public domain', 'url': 'https://www.census.gov/topics/employment/industry-occupation/guidance/indexes.html'},
        {'name': 'SOC 2020 Volume 2: the coding index', 'by': 'UK Office for National Statistics', 'licence': 'Open Government Licence v3.0', 'url': 'https://www.ons.gov.uk/methodology/classificationsandstandards/standardoccupationalclassificationsoc/soc2020'},
        {'name': 'ESCO occupations', 'by': 'European Commission', 'licence': 'CC BY 4.0', 'url': 'https://esco.ec.europa.eu/'},
        {'name': 'National Occupational Classification 2021 V1.0', 'by': 'Statistics Canada', 'licence': 'Open Government Licence - Canada', 'url': 'https://www.statcan.gc.ca/en/subjects/standard/noc/2021/indexV1'},
        {'name': 'Student Handbook 2025/2026', 'by': 'University Grants Commission, Sri Lanka', 'licence': 'Public document', 'url': 'https://www.ugc.ac.lk/downloads/admissions/Handbook_2025_26/student_handbook_english.pdf'},
        {'name': 'TVET Guide 2026 (TVEC accredited course register)', 'by': 'Tertiary and Vocational Education Commission', 'licence': 'Public register', 'url': 'https://nvq.gov.lk/TVET_GUIDE/'},
    ],
}
json.dump(meta, open(os.path.join(OUT, 'meta.json'), 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))

print('\nTOTAL unique job titles:', len(items), dict(src_count))
print('ISCO groups', len(groups), ' with a university course', sum(1 for g in groups.values() if g['ugc']),
      ' with an NVQ course', sum(1 for g in groups.values() if g['nvq']),
      ' with a gov route', sum(1 for g in groups.values() if g['gov']))
print('UGC courses', len(ugc_out), ' without a job link', [c['name'] for c in ugc_out if not c['isco']])
print('NVQ courses', len(nvq_out), ' without a job link', sum(1 for c in nvq_out if not c['isco']))
for s in STREAMS:
    print('  stream', s['name'], s['courses'], 'courses ->', s['groups'], 'groups,', s['titles'], 'titles')
for w in meta['worlds']:
    print('  world', w['name'], w['count'])
