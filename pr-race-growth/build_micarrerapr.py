"""MiCarreraPR archive cards -> event list with modality (in-person / virtual / hybrid)."""
import json
import re

from common import is_trail, municipio, sport_of

MES = {m: i + 1 for i, m in enumerate("enero febrero marzo abril mayo junio julio agosto septiembre octubre noviembre diciembre".split())}
SPORT_MAP = {"Triathlon": "Triathlon", "Duathlon": "Duathlon", "Nado": "Swim", "Ciclismo": "Cycling"}


def parse_date(s):
    m = re.search(r"(\d{1,2}) de (\w+) de (\d{4})", s or "")
    return f"{m[3]}-{MES[m[2].lower()]:02d}-{int(m[1]):02d}" if m else None


def main():
    cards = json.load(open("raw/pr_races_micarrerapr.json"))
    out = []
    for c in cards:
        raw = c["raw"]
        if c["mod"] == "virtual":
            # virtual cards: "Envíos abiertos | Fecha límite: ... | NAME | Fecha del evento | DATE | ..."
            parts = [p.strip() for p in raw.split("|")]
            # the name is the field right before "Fecha del evento" (some cards have no deadline line)
            idx = next((i for i, p in enumerate(parts) if p.startswith("Fecha del evento")), None)
            name = parts[idx - 1] if idx and idx > 0 else (parts[2] if len(parts) > 2 else c["name"])
            if name.startswith(("Envíos", "Fecha límite")):
                name = c["name"]
            date = parse_date(raw.split("Fecha del evento")[-1]) or parse_date(raw)
            sport = sport_of(name)
        else:
            name, date = c["name"], parse_date(c["when"])
            sport = SPORT_MAP.get(c["sport"]) or sport_of(name)
        links = c["links"]
        rr = sorted({int(x) for l in links for x in re.findall(r"racerecord\.com/race/(?:leaderboard|show|publishedReport)/(\d+)", l)})
        rre = sorted({int(x) for l in links for x in re.findall(r"racerecord\.com/event/show/(\d+)", l)})
        sh = sorted({x for l in links for x in re.findall(r"sporthive\.com/events/(\d+)", l)})
        out.append({
            "event_name": name.strip(), "date": date, "location_raw": c["loc"] if c["mod"] != "virtual" else None,
            "municipality": municipio(c["loc"], name) if c["mod"] != "virtual" else None,
            "sport_label": c["sport"], "sport": sport, "is_trail": is_trail(name),
            "modality": "Virtual" if c["mod"] == "virtual" else ("Hybrid (in-person + virtual)" if "Resultados virtuales" in raw else "In-person"),
            "rr_race_ids": rr, "rr_event_ids": rre, "sporthive_ids": sh,
            "has_pdf": any(l.endswith(".pdf") for l in links),
            "other_results": [l for l in links if "active.com" in l or "raceresult" in l],
        })
    json.dump(out, open("stage_micarrerapr.json", "w"), ensure_ascii=False)
    from collections import Counter
    print(len(out), Counter(o["modality"] for o in out), Counter((o["date"] or "?")[:4] for o in out))
    print("no date:", [o["event_name"] for o in out if not o["date"]][:5])
    print("no muni:", [(o["event_name"], o["location_raw"]) for o in out if not o["municipality"] and o["modality"] != "Virtual"][:15])


if __name__ == "__main__":
    main()
