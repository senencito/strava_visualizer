"""RaceResult (all PR timers) + RunSignup extras -> race-level rows, same shape as the other stage files."""
import json
import re

from common import dist_bucket, is_trail, is_virtual, municipio, sport_of, strip

TYPE_SPORT = {
    "Triathlon": "Triathlon", "Aquathlon": "Triathlon", "Duathlon": "Duathlon",
    "Cycling": "Cycling", "Mountain Bike": "Cycling", "Cyclocross": "Cycling", "Bike Tour": "Cycling",
    "Obstacle Course Race": "Obstacle/Fitness", "Kayak": "Paddle", "Standup Paddleboarding": "Paddle",
    "Trail Running": "Running", "Running": "Running", "Walking": "Running",
}
SKIP_EVENT = re.compile(r"standing|ranking|ranqueo|series points|puntuaci|campeonato acumulado|season", re.I)


def contest_distance(name):
    """Distance in metres from a contest label, or None."""
    n = strip(name)
    if re.search(r"\b(medio marat|half marat|media marat|21 ?k|21\.1)", n):
        return 21097
    # an explicit distance wins over "maraton" (in PR "maraton" often names any road race: "Maraton 5km del Pavo")
    m = re.search(r"(\d+(?:[.,]\d+)?)\s*(k|km|kms|kilometros?)\b", n)
    if m:
        return float(m[1].replace(",", ".")) * 1000
    if re.search(r"\bmarat(on|hon)\b", n) and not re.search(r"medio|half|media", n):
        return 42195
    m = re.search(r"(\d+(?:[.,]\d+)?)\s*(millas?|miles?|mi)\b", n) or (re.search(r"\b(una|1)\s*milla\b", n) and re.match(r"(1)", "1"))
    if m:
        v = float(str(m[1]).replace(",", ".")) if m[1] not in ("una",) else 1.0
        return v * 1609.34
    if re.search(r"\b(milla|mile)\b", n):
        return 1609.34
    m = re.search(r"(\d{2,5})\s*(m|mts|metros|meters)\b", n)
    if m:
        return float(m[1])
    return None


def is_kids(name):
    return bool(re.search(r"\b(kid|kids|nino|ninos|nina|ninas|infantil|juvenil|tri ?kids|menores)\b", strip(name)))


def norm_timer(t):
    t = (t or "").lower().strip()
    t = re.sub(r"^https?://", "", t)
    t = re.sub(r"^www\.", "", t)
    t = re.split(r"[/,\s]", t)[0]
    names = {"tiempodellegada.com": "Tiempodellegada", "miresultadoonline.com": "MiResultadoOnline", "mioresultadoonline.com": "MiResultadoOnline",
             "officialresultspr.com": "Official Results PR", "eventixsports.com": "Eventix Sports", "regiticket.com": "Regiticket", "official-results.com": "Official Results PR"}
    return names.get(t, t or "Timer not named (RaceResult)")


AGE_VAL = re.compile(r"^\s*(infantil\s*)?\d{1,2}\s*[-–/]\s*\d{1,2}\s*(m|f|años|anos|masculino|femenino|ninos|ninas|niños|niñas)?\s*$", re.I)
# result lists the crawl's base request missed (checked by hand on the event's results page); relay teams count as one finish
EXTRA_LISTS = {"370610": {"Relevo 2 participantes": 90, "Relevo 8 participantes": 53}}  # 42K Toa Baja Maraton 2026
# events named "Maraton ..." that are really 5Ks (checked against their own labeled 5K lists)
FIVE_K_MARATON = re.compile(r"maraton del pavo aibonito|race for the cure", re.I)


def main():
    recs = json.load(open("raw/pr_races_raceresult.json"))
    rows, events_no_results = [], []
    for r in recs:
        name = " ".join((r.get("name") or "").split())
        if r.get("type") == "Sled Dog":
            continue  # soapbox races (Carritos de Palo) listed as sled dog: not endurance
        if SKIP_EVENT.search(name) or r.get("status") != "ok":
            continue
        timer = norm_timer(r.get("timer"))
        base_sport = TYPE_SPORT.get(r.get("type"))
        ev_sport = base_sport or sport_of(name)
        if ev_sport == "Running":
            ev_sport = sport_of(name)
        trail = r.get("type") == "Trail Running" or is_trail(name)
        muni = municipio(r.get("loc"), name)
        per = {k: v for k, v in (r.get("counts") or {}).items() if v}
        per.update(EXTRA_LISTS.get(str(r.get("id")), {}))
        if not per:
            continue  # results page exists but no finishers published
        dlist = [x for x in (r.get("dist") or "").split(",") if x.strip()]
        # event-level fallback for lists with no distance (wheelchair, age groups): explicit km in the name,
        # else the biggest list that does state a distance, else the name ("maraton") or the single listed distance
        labeled = [(n, contest_distance(v)) for v, n in per.items() if v != "_all" and contest_distance(v) and not is_kids(v)]
        km_name = re.search(r"\d\s*(k|km|kms)\b", strip(name))
        ev_dm = (contest_distance(name) if km_name else None) or (max(labeled)[1] if labeled else None) \
            or (5000 if FIVE_K_MARATON.search(strip(name)) else None) \
            or contest_distance(name) or (contest_distance(dlist[0]) if len(dlist) == 1 else None)
        kids_event = is_kids(name)
        gen = r.get("gender") or {}
        for v, n in per.items():
            label = "" if v == "_all" else v
            sport = ev_sport
            if sport == "Running" and label:
                s2 = sport_of(label)
                if s2 in ("Triathlon", "Duathlon", "Swim", "Cycling"):
                    sport = s2
            dm = contest_distance(label) if label else None
            if dm is None:
                dm = ev_dm
            kids = kids_event or is_kids(label) or (bool(AGE_VAL.match(label)) and sport == "Running")
            bucket = dist_bucket(dm, sport)
            if sport == "Running" and (kids or (dm is not None and dm < 1500)):
                bucket = "Kids/<1.5K"
            rows.append({
                "source": "RaceResult", "source_event_id": str(r["id"]), "timer": timer,
                "event_name": name, "date": r.get("date"), "location_raw": r.get("loc"), "municipality": muni,
                "sport": sport, "race_name": label,
                "is_trail": trail, "is_virtual": is_virtual(name + " " + label),
                "distance_m": round(dm) if dm else None, "distance_bucket": bucket, "finishers": int(n),
                "men": (gen.get(v) or {}).get("men"), "women": (gen.get(v) or {}).get("women"),
                "avg_speed_kmh": None, "avg_time": None, "median_time": None,
            })
    # RunSignup races with results not on RaceResult
    rsu = [
        {"id": "RSU-172100", "name": "Race For The Cure - Puerto Rico", "date": "2024-10-06", "loc": "San Juan", "timer": "Tiempodellegada",
         "races": [("5k Overall", 5000, 9430)], "source": "RunSignup"},
        {"id": "RSU-142957", "name": "PGB Corporate 5K, Run 4 Her \"I Love Crash Boat\" Edition", "date": "2025-04-27", "loc": "Aguadilla",
         "timer": "RunSignup (timer not named)", "races": [("Overall", 5000, 245)]},
    ]
    # Race for the Cure 2025/2026: read directly from RaceResult earlier; used until the crawl reaches those events
    have = {str(r["id"]) for r in recs if r.get("status") == "ok"}
    if "365443" not in have:
        rsu.append({"id": "RR365443", "name": "Race for the Cure - Puerto Rico", "date": "2025-10-05", "loc": "San Juan", "timer": "Tiempodellegada", "races": [("5k Overall", 5000, 7376)], "source": "RaceResult"})
    if "417441" not in have:
        rsu.append({"id": "RR417441", "name": "Race for the Cure", "date": "2026-10-04", "loc": "San Juan", "timer": "Tiempodellegada", "races": [("5k Overall", 5000, 7691)], "source": "RaceResult"})
    for e in rsu:
        for rn, dm, n in e["races"]:
            rows.append({"source": e.get("source", "RunSignup"), "source_event_id": e["id"], "timer": e["timer"], "event_name": e["name"],
                         "date": e["date"], "location_raw": e["loc"], "municipality": municipio(e["loc"]), "sport": "Running",
                         "race_name": rn, "is_trail": False, "is_virtual": False, "distance_m": dm,
                         "distance_bucket": dist_bucket(dm, "Running"), "finishers": n, "men": None, "women": None,
                         "avg_speed_kmh": None, "avg_time": None, "median_time": None})
    events_no_results.append({"source": "RunSignup", "source_event_id": "RSU-156338", "timer": "RunSignup (timer not named)",
                              "event_name": "Warriors Obstacles Race (Puerto Rico)", "date": "2024-04-13", "location_raw": "Salinas",
                              "municipality": "Salinas", "sport": "Obstacle/Fitness", "is_virtual": False})
    json.dump(rows, open("stage_raceresult.json", "w"), ensure_ascii=False)
    json.dump(events_no_results, open("stage_raceresult_noresults.json", "w"), ensure_ascii=False)
    from collections import Counter
    print(len(rows), "race rows,", len({r['source_event_id'] for r in rows}), "events with results;", len(events_no_results), "without")
    print(Counter(r["timer"] for r in rows))
    print(Counter(r["distance_bucket"] for r in rows).most_common(20))
    print("no muni:", Counter(r["location_raw"] for r in rows if not r["municipality"]).most_common(15))


if __name__ == "__main__":
    main()
