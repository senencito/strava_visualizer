#!/usr/bin/env bash
# Rebuild data/pr_race_events.csv and data/pr_race_distances.csv from the scraped files in raw/.
set -euo pipefail
cd "$(dirname "$0")"
python3 build_sporthive.py
python3 build_racerecord.py
python3 build_micarrerapr.py
python3 build_raceresult.py
python3 merge.py
