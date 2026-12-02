"""RaceRecord race statistics -> one row per race (distance)."""
import json
import re

from common import dist_bucket, is_trail, is_virtual, municipio, sport_of, strip


def t2s(t):
    if not t or not re.fullmatch(r"\d+(:\d+){1,2}(\.\d+)?", t):
        return None
    p = [float(x) for x in t.split(":")]
    return p[0] * 3600 + p[1] * 60 + p[2] if len(p) == 3 else p[0] * 60 + p[1]


def dist_m(dist, rname):
    d = (dist or "").strip()
    m = re.fullmatch(r"([\d.]+) (kilometers|miles)", d)
    if m:
        return float(m[1]) * (1609.34 if m[2] == "miles" else 1000)
    if re.search(r"swim|bike", d, re.I):
        legs = re.findall(r"([\d.]+)\s*(K|Mile)\b", d)
        return sum(float(v) * (1609.34 if u == "Mile" else 1000) for v, u in legs) or None
    for src in (rname or "", d):
        m = re.search(r"(\d+(?:[.,]\d+)?)\s*(k|km|mi|millas?|mile)\b", src, re.I)
        if m:
            v = float(m[1].replace(",", "."))
            return v * (1609.34 if m[2].lower().startswith("mi") else 1000)
        m = re.search(r"(\d+)\s*m(etros)?\b", src, re.I)
        if m:
            return float(m[1])
    return None


def main():
    txt = open("raw/racerecord_compact.txt", encoding="utf-8").read()
    ev_part, rs_part = txt.split("\nRS\n")
    ev = {}
    for line in ev_part.splitlines()[1:]:
        eid, name, date, loc = line.split("|")
        ev[int(eid)] = {"eid": int(eid), "name": name, "date": date, "loc": loc}
    races = []
    for line in rs_part.strip().splitlines():
        rid, eid, rname, dist, fin, men, women, avg, med, date = line.split("|")
        races.append({"rid": int(rid), "eid": int(eid), "rname": rname.replace("_", " "), "dist": dist, "fin": int(fin),
                      "men": int(men) if men else None, "women": int(women) if women else None,
                      "avg": avg or None, "med": med or None, "date": date})
    rows = []
    for r in races:
        if r.get("err") or not r.get("fin"):
            continue
        e = ev.get(r.get("eid")) or ev.get(r.get("ev")) or {}
        title = r.get("title") or ""
        ename = e.get("name") or title.split(" 20")[0]
        date = r.get("date") or e.get("date")
        mth = re.match(r"(\d+)/(\d+)/(\d{4})", date or "")
        date = f"{mth[3]}-{int(mth[1]):02d}-{int(mth[2]):02d}" if mth else None
        rname = r.get("rname") or ""
        sport = sport_of(ename + " " + rname)
        if re.search(r"swim|bike", r.get("dist") or "", re.I) and sport == "Running":
            sport = "Duathlon" if "Swim" not in (r.get("dist") or "") else "Triathlon"
        dm = dist_m(r.get("dist"), rname) if r.get("dist") != "kids" else None
        avg, med = t2s(r.get("avg")), t2s(r.get("med"))
        v = round(dm / 1000 / (avg / 3600), 2) if dm and avg else None
        if v and sport == "Running" and v > 25:
            v = None
        rows.append({
            "source": "RaceRecord", "source_event_id": str(e.get("eid") or r.get("ev")), "timer": "MiCarreraPR",
            "event_name": ename, "date": date, "location_raw": e.get("loc"),
            "municipality": municipio(e.get("loc"), ename), "sport": sport, "race_name": rname,
            "is_trail": is_trail(ename), "is_virtual": is_virtual(ename + " " + rname),
            "distance_m": round(dm) if dm else None, "distance_bucket": "Kids/<1.5K" if r.get("dist") == "kids" and sport == "Running" else dist_bucket(dm, sport),
            "finishers": r["fin"], "men": r.get("men"), "women": r.get("women"),
            "avg_speed_kmh": v, "avg_time": r.get("avg"), "median_time": r.get("med"),
        })
    json.dump(rows, open("stage_racerecord.json", "w"), ensure_ascii=False)
    from collections import Counter
    print(len(rows), "rows,", len({r['source_event_id'] for r in rows}), "events")
    print(Counter(r["distance_bucket"] for r in rows))
    print("no dist:", [(r["event_name"], r["race_name"]) for r in rows if not r["distance_m"]][:10])
    print("no date/muni:", [(r["event_name"], r["date"], r["location_raw"]) for r in rows if not r["date"] or not r["municipality"]][:10])


if __name__ == "__main__":
    main()
