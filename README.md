# Futures Map

One full-screen page for Sri Lankan school students: a network map of **118,539 job titles** from
around the world, and every Sri Lankan route towards them.

```
You ─┬─ Without O/L ─┬─ start work, learn on the job ─ elementary job families (ISCO major group 9)
     │               └─ NVQ courses open to grade 8, grade 9 or "up to O/L" (161)
     ├─ After O/L ───┬─ A/L streams (6) ─ state university degrees (124)
     │               ├─ NVQ courses needing an O/L pass (28)
     │               └─ public service after O/L, after NVQ Level 5
     └─ After A/L ───┬─ NVQ courses needing A/L (48)
                     └─ public service and professions after A/L, after a degree
        ... all lead to 429 job families (118,539 titles) in 12 fields of work
```

An NVQ course sits under the **lowest** entry level any of its offerings accepts, from the
`entry` field of the TVEC register. "Upto O/L" in that register means schooling up to O/L with no pass needed.

## Run it

```bash
cd app
python -m http.server 8765        # then open http://localhost:8765
```

It has to be served over http, because it loads `data/*.json`. Everything else is local, including d3
(`app/vendor/d3.min.js`), so a monitor can run it offline. The only external request is the Inter web font.

**On a monitor:** open it full screen (F11). A tour starts by itself: every 11 seconds it lights up
one possible future and every route that leads to it, with the job title in large type. Any touch
pauses the tour, and it restarts 90 seconds after the last touch.

**What students can do:** drag and zoom the map; click any node to light every route to it and open
its panel (routes, universities, districts, and all job titles in a family, with a filter); or search
for a job, course or field.

| URL option | Effect |
|---|---|
| `?district=Batticaloa` | NVQ courses not offered in that district are dimmed, and the panels give district counts (also saved from the dropdown) |
| `?focus=g:2221` | open on one node (`g:` + ISCO code, a course id such as `u12`/`n40`, `gov:mso`, `s:bio`, `w:health`, `st:pre`, `work`) |
| `?tour=0` | start without the tour |

## Data

| Source | What it gives | Licence |
|---|---|---|
| O*NET 31.0 (US Dept of Labor) | 55k titles, job descriptions | CC BY 4.0 |
| US Census occupation index, 2022 and 2019 editions | 58k index titles | Public domain |
| UK ONS SOC 2020 coding index | 32k titles with ISCO-08 codes | OGL v3 |
| ESCO (European Commission) | 2,938 occupations, 33k labels, descriptions | CC BY 4.0 |
| Canada NOC 2021 V1.0 | 33k example titles | OGL Canada |
| UGC Student Handbook 2025/2026 | 121 degree courses, 255 course codes by university, A/L streams, entry rules (2.2), O/L grades (pp. 149-150), 2024/25 minimum Z-scores by district (Section 9), admission rules (1.2, 1.6) | public document |
| TVEC TVET Guide 2026 (nvq.gov.lk) | 525 courses, 8,442 offerings at 927 centres, by district, level, length, language and entry | public register |
| `nvq_providers_enriched.js` (a May 2026 copy of the same register) | centre phone numbers (773 centres), NCS unit titles for 157 courses | imported by `scripts/import-nvq-providers.mjs` |
| `data/sl/gov-routes.json` | 33 public-service and professional routes, each with who can apply, age and source | checked 2026-12-03 against official notices |

After normalising and removing duplicates and plurals, **118,539 unique titles** remain
(onet 36,969 · esco 30,376 · noc 21,053 · ons 20,533 · census 9,608). 70,952 of them have their own description.
**guide-me.lk** was the starting idea. Its course data comes from the official TVEC register, which
this project reads directly, because guide-me.lk's robots.txt blocks AI crawlers.

### How it fits together

- Every title is placed in one of 429 **ISCO-08 unit groups** ("job families"). ESCO and ONS titles
  already carry ISCO codes. The US SOC and Canadian NOC codes get theirs from a **crosswalk learned
  from the data**: titles that appear in both an ISCO source and a SOC/NOC source vote.
- **Worlds** come from a hand-written ISCO → world map (`ISCO3_WORLD`, `ISCO4_WORLD` in `build.py`).
- **University courses → job families**: hand-written rules (`UGC_ISCO`).
- **NVQ courses → job families**: hand-written rules (`NVQ_ISCO`), then a word matcher for the rest.
- **A/L streams → courses**: parsed from the handbook's stream lists (section 2.1).

### Rebuild

```bash
bash scripts/fetch-sources.sh     # downloads into data/raw/ (about 120 MB)
node scripts/fetch-nvq.mjs        # TVEC register, one page per sector
node scripts/fetch-esco.mjs       # ESCO API, slow (~40 min); some pages 500 and fall back to one record at a time
node scripts/parse-ugc.mjs        # handbook -> data/ugc-courses.json
node scripts/parse-ugc-reqs.mjs   # handbook section 2.2 -> data/ugc-reqs.json (entry rules)
python scripts/parse-ugc-cutoffs.py  # Section 9 -> data/ugc-cutoffs.json (266 columns x 25 districts; needs PyMuPDF)
python scripts/parse-ugc-ol.py       # pp. 149-150 -> data/ugc-ol.json (O/L grades by course code)
node scripts/import-nvq-providers.mjs <nvq_providers_enriched.js>  # -> data/nvq-providers.json
python scripts/build.py           # -> app/data/jobs.json + meta.json
```

## Things to know before showing it

- **A job title is not a job vacancy.** These are names people use for their work. Several titles can
  mean the same job, and some are used only in one country. The screen says "jobs people do", not "jobs open".
- **Machines & Making is the biggest world (45k)** because the US and UK indexes list thousands of
  factory roles. That reflects the data, not the size of the field in Sri Lanka.
- **Routes are a guide.** Courses link to job families, not to guaranteed jobs.
- **What was checked (2026-12-03):** every public-service route against the current Gazette or the
  institution's own notice (29 confirmed; 4 shown with a yellow "not yet confirmed" warning: Principals'
  Service, Development Officers, soldiers/sailors/airmen, Public Health Midwife; Samurdhi Officer was
  removed, no current notice). Degree entry rules are quoted from the UGC Handbook 2025/26 section 2.2
  (103 of 121 courses; the rest point to the handbook), with the 16 aptitude-test courses flagged.
  Rules change with each Gazette: **recheck `gov-routes.json` before every exhibition.**
- **Z-scores are last year's (2024/25, A/L 2024).** The degree panel shows each university's course code and the
  lowest Z-score that won a place, for the chosen district. "No one qualified" is the handbook's NQC. Three new
  courses (Sports Science at Kelaniya, GIS at Ruhuna, Electronic and Intelligent Systems Engineering at
  Peradeniya) have no figure yet. Seven GWUIM courses in the cut-off table were suspended for 2025/26 and are not shown.
- **From the provider file, only what we can stand behind is used:** centre phone numbers (matched by TVEC
  registration number) and National Competency Standard unit titles. Left out: contact persons' names, the
  generated course "overviews" (marketing text, not TVEC), map coordinates (geocoded guesses), and centres or
  courses that are no longer in today's register.
- **TVEC "Upto O/L"** is read as "studied up to O/L, no pass needed". The register supports this (it lists
  "Pass O/L" separately) but TVEC publishes no definition.
- **Removed for a school audience:** 284 titles (sex industry, drug dealing, gambling, cannabis, fortune
  telling): `NOT_FOR_SCHOOLS` in `build.py`.
- **Descriptions come from US (O*NET) and EU (ESCO) sources** and can mention rules from those countries.
- English only so far. Tamil and Sinhala are the obvious next step.
