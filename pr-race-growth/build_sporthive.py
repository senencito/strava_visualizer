"""Collapse Sporthive race splits (gender/overall/wheelchair) into one row per event x distance."""
import json
import re
from collections import defaultdict

from common import dist_bucket, is_trail, is_virtual, municipio, sport_of, strip

SUBSET = re.compile(r"\b(top \d+|socio|empleado|salinense|nacional|internacional|team|estudiante|invitado|amarrado|"
                    r"fajarden|ninos|ninas|relay|relevo|adaptado|patinador|impediment|diversidad|uniciclo|sordo|"
                    r"andador|bicicleta|bicleta|patines|rodada)", re.I)
GENERAL = re.compile(r"(general|overall|all challenges|resultados?$|^\d+k overall$)", re.I)
GENDER = re.compile(r"(masc|mascu|macul|male|femen|femm|female|feme|hombre|mujer|silla|wheel)", re.I)


def collapse(races, sport):
    by_m = defaultdict(list)
    for r in races:
        if r.get("c") is None or r.get("m") in (None, 0):
            continue
        by_m[r["m"]].append(r)
    out = []
    for m, rs in by_m.items():
        names = [strip(r["n"]) for r in rs]
        both = lambda n: bool(re.search(r"masc", n) and re.search(r"fem", n))
        general = [r for r, n in zip(rs, names) if ((GENERAL.search(n) and not GENDER.search(n)) or both(n)) and not SUBSET.search(n)]
        parts = [r for r, n in zip(rs, names) if GENDER.search(n) and not both(n) and not SUBSET.search(n)]
        relay = [r for r, n in zip(rs, names) if re.search(r"relevo|relay", n)]
        # de-dupe identical split rows (some events publish the same split twice)
        seen, uniq = set(), []
        for r in parts:
            k = (strip(r["n"]), r["c"])
            if k not in seen:
                seen.add(k); uniq.append(r)
        s_parts = sum(r["c"] for r in uniq)
        g = max((r["c"] for r in general), default=0)
        fin = max(g, s_parts)
        if fin == 0 and rs:  # only subset-style categories present (e.g. a single unnamed race)
            fin = max(r["c"] for r in rs)
        if sport in ("Triathlon", "Duathlon"):
            fin += sum(r["c"] for r in relay)  # relay teams count as finishing entries
        # weighted avg speed over gender splits (fallback general)
        src = [r for r in uniq if r.get("v")] or [r for r in general if r.get("v")]
        w = sum(r["c"] for r in src)
        v = sum(r["v"] * r["c"] for r in src) / w if w else None
        if v and sport == "Running" and v > 25:   # corrupt distance/time combos
            v = None
        out.append({"distance_m": m, "finishers": fin, "avg_speed_kmh": round(v, 2) if v else None,
                    "men": sum(r["c"] for r in uniq if re.search(r"masc|macul|\bmale\b|hombre", strip(r["n"]))) or None,
                    "women": sum(r["c"] for r in uniq if re.search(r"femen|femm|female|mujer|feme", strip(r["n"]))) or None})
    return out


def main():
    evs = {}
    for e in json.load(open("raw/pr_races_sporthive.json")):
        evs[e["id"]] = e
    sh = json.load(open("raw/pr_races_speedhive_all.json"))
    for e in sh["events"]:
        evs.setdefault(e["id"], e)
    mc_ids = {e["id"] for e in json.load(open("raw/pr_races_sporthive.json"))}
    rows = []
    for e in evs.values():
        if e.get("err") or e.get("cc") != "PR":
            continue
        sport = sport_of(e["name"], e.get("type"))
        name_l = e["name"].lower()
        is_ultra = re.search(r"\bultra\b", name_l) and "sembr" in name_l
        if is_ultra:
            sport = "Running"  # Sembrando Vida ultra is a run (5K + 60K event), not a triathlon
        races_in = []
        for x in e["races"]:
            x = dict(x)
            # known source errors (checked against other platforms / other years)
            if "ibiza" in name_l and x.get("m") == 21000:
                continue  # 959-runner "21k" list uploaded into a 5K; RaceRecord's copy has only the 5K
            if re.search(r"\b5\s?k\b", name_l) and 5000 < (x.get("m") or 0) <= 8100:
                x["m"] = 5000  # a race named 5K entered as 5 miles / 6 km / 5.68 km
            if is_ultra and (x.get("m") or 0) > 15000:
                x["m"] = 60000  # the ultra's partial-distance lists belong to its 60K
            races_in.append(x)
        for r in collapse(races_in, sport):
            if r["distance_m"] > 300000:  # bogus (e.g. 600,000 m kids heats)
                continue
            rows.append({
                "source": "Sporthive", "source_event_id": e["id"], "timer": "MiCarreraPR" if e["id"] in mc_ids else "Other (MyLaps)",
                "event_name": e["name"].strip(), "date": e["date"][:10], "location_raw": e.get("loc"),
                "municipality": municipio(e.get("loc"), e["name"]), "sport": sport,
                "is_trail": is_trail(e["name"]), "is_virtual": is_virtual(e["name"]),
                "distance_bucket": dist_bucket(r["distance_m"], sport), **r,
            })
    json.dump(rows, open("stage_sporthive.json", "w"), ensure_ascii=False)
    print(len(rows), "race rows from", len({r['source_event_id'] for r in rows}), "events")


if __name__ == "__main__":
    main()
