#!/usr/bin/env bash
# Download every raw source into data/raw/. Safe to re-run: existing files are kept.
# Then: node scripts/fetch-nvq.mjs · node scripts/fetch-esco.mjs (slow, ~40 min) ·
#       pdftotext (below) · node scripts/parse-ugc.mjs · python scripts/build.py
set -euo pipefail
cd "$(dirname "$0")/../data/raw"
UA="Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130 Safari/537.36"
get() { [ -s "$2" ] && { echo "have $2"; return; }; mkdir -p "$(dirname "$2")"; curl -sSL -A "$UA" "$1" -o "$2"; echo "got  $2"; }

# O*NET 31.0 (US DoL, CC BY 4.0)
get https://www.onetcenter.org/dl_files/database/db_31_0_csv.zip onet/onet.zip
[ -d onet/db_31_0_csv ] || (cd onet && unzip -q onet.zip)
# US Census occupation indexes (public domain)
CB=https://www2.census.gov/programs-surveys/demo/guidance/industry-occupation
get "$CB/Census-2022-Occupation-Index_Final.xlsx" census/occ-index-2022.xlsx
get "$CB/Alphabetical-Index-of-Occupations-December-2019_Final.xlsx" census/Alphabetical-Index-of-Occupations-December-2019_Final.xlsx
# UK ONS SOC 2020 coding index (OGL v3). The file name changes with each version: check the page if this 404s.
get "https://www.ons.gov.uk/file?uri=/methodology/classificationsandstandards/standardoccupationalclassificationsoc/soc2020/soc2020volume2codingrulesandconventions/soc2020volume2thecodingindexexcel20260827v4.xlsx" ons/soc2020-index.xlsx
# Canada NOC 2021 V1.0 elements (OGL Canada). The /en/statistical-programs/ URL answers 503; this one works.
get https://www.statcan.gc.ca/en/subjects/standard/noc/2021/indexV1/noc-2021-v1.0-elements.csv noc/elements.csv
# UGC Student Handbook 2025/2026
get https://www.ugc.ac.lk/downloads/admissions/Handbook_2025_26/student_handbook_english.pdf ugc/handbook-2025-26-en.pdf
[ -s ugc/hb.txt ] || pdftotext -layout ugc/handbook-2025-26-en.pdf ugc/hb.txt
# The "Uni-Codes" table is on PDF pages 149-155 of this edition: re-check for a new handbook.
[ -s ugc/unicodes.txt ] || pdftotext -f 149 -l 155 -raw ugc/handbook-2025-26-en.pdf ugc/unicodes.txt
# TVEC course-name list (the per-sector register is fetched by fetch-nvq.mjs)
get https://nvq.gov.lk/TVET_GUIDE/courseName.php nvq/courseName.html
