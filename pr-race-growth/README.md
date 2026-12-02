# Puerto Rico race growth, 2023–2026

Timed endurance events in Puerto Rico (running, trail, triathlon, duathlon, swim, paddle, cycling, obstacle), scraped from the public results sites that publish them. The data feeds the "Puerto Rico race growth" dashboard.

## Data files

Load these straight from GitHub (CORS is open on raw.githubusercontent.com):

```
https://raw.githubusercontent.com/senencito/strava_visualizer/main/pr-race-growth/data/pr_race_events.csv
https://raw.githubusercontent.com/senencito/strava_visualizer/main/pr-race-growth/data/pr_race_distances.csv
```

```js
const events = await d3.csv('https://raw.githubusercontent.com/senencito/strava_visualizer/main/pr-race-growth/data/pr_race_events.csv');
```

### `data/pr_race_events.csv`: one row per event

An event is one real-world race day or weekend. A multi-day weekend (e.g. Lola Challenge) is one row with all its distances.

| Column | Meaning |
|---|---|
| `event_uid` | Stable id: `SH-` Sporthive/Speedhive, `RR-` RaceRecord, `RX-` RaceResult/RunSignup, `MC-` MiCarreraPR archive card without its own results |
| `date`, `year`, `month` | First race day |
| `event_name` | As published (weekends get " Weekend" appended) |
| `municipality` | Normalized to the 78 municipalities; `location_raw` is the original text |
| `sport` | Running, Trail running, Triathlon, Duathlon, Swim, Paddle, Cycling, Obstacle/Fitness |
| `main_distance` | Distance group with the most finishers |
| `distances_km` | Every distance raced, in km |
| `distance_groups` | Pipe-separated distance groups present (Kids/<1.5K, <5K, 5K, 6–9K, 10K, 11–20K, Half (21K), 22–41K, Marathon (42K), Ultra (43K+), or the sport name for non-running) |
| `finishers` | Finishes summed over all distances; blank when results were PDF-only |
| `men`, `women` | Finishers by gender where results split them (blank otherwise) |
| `modality` | In-person, Virtual, or Hybrid (in-person + virtual) |
| `is_virtual`, `has_virtual_option`, `is_trail` | Flags |
| `timer` | Timing company |
| `source` | Site the numbers came from |
| `source_site` | Site credited in the dashboard: everything MiCarreraPR timed counts as MiCarreraPR |
| `results_available` | False for events listed without machine-readable results |

### `data/pr_race_distances.csv`: one row per race (event × distance)

`event_uid` joins to the events file. Columns: `date`, `event_name`, `municipality`, `sport`, `race_name`, `distance_m`, `distance_bucket`, `finishers`, `men`, `women`, `avg_speed_kmh`, `avg_time`, `median_time`, `is_trail`, `is_virtual`, `timer`, `source`.

## Sources

- **MiCarreraPR**: its results archive, with results hosted on Sporthive (to Feb 2026) and RaceRecord (from Mar 2026)
- **Sporthive / Speedhive (MyLaps)**: every Puerto Rico event
- **RaceResult**: every Puerto Rico event (Tiempodellegada, MiResultadoOnline, Official Results PR, Eventix Sports and others)
- **RunSignup**: a few events not published elsewhere

## How events are counted

- The same event published on several sites or uploaded twice is merged: same municipality, within 2 days, similar name. For each distance, the copy with the most finishers is kept (re-uploads are not summed).
- MiCarreraPR's copy takes priority unless it is missing results or has more than 10% fewer finishers than the best copy.
- Known source errors are corrected in the build scripts (e.g. a bogus 21K on the 5K Ibiza upload, 5-mile distances entered for 5K races, the 2025 Lola date).
- Untimed fun runs aren't on any results site, so totals are a floor, not a census.
- Virtual results only exist from 2026 (when MiCarreraPR began publishing them).

## Status

Complete: every Puerto Rico event on RaceResult from 2023 through November 2026 is included (crawl finished Dec 1, 2026). The first Toa Baja Maratón (Jan 12, 2025) is missing because its results are not on any of the sources.

## Rebuild

`distance_overrides.csv` holds hand-checked fixes for result lists that never state a distance (drop, distance or sport). `raw/` holds the scraped event and race counts (no participant names). To rebuild the CSVs:

```bash
cd pr-race-growth
./run_all.sh
```

Requires Python 3.9+ with no extra packages.

## Dashboard for any website (Squarespace)

`dashboard/` holds a stand-alone copy of the dashboard that loads the CSVs above from GitHub:

- `embed.html`: paste its whole contents into a Squarespace **Code Block**.
- `index.html`: the same dashboard as a full web page (for GitHub Pages or an iframe).
- `dashboard.src.html`, `dashboard.js`, `runtime.js`: the sources; run `python3 dashboard/build.py` after editing them.

The page reads `main`, so the data has to be merged into `main` first.
