"""Merge Sporthive, RaceRecord, MiCarreraPR archive and Speedhive cycling index into events + races tables."""
import os as _os; _os.makedirs("data", exist_ok=True)
import csv
import re
import json
from collections import defaultdict
from datetime import date

from common import dist_bucket, is_trail, municipio, name_key, sport_of

sh = json.load(open("stage_sporthive.json"))
rr = json.load(open("stage_racerecord.json"))
mc = json.load(open("stage_micarrerapr.json"))
idx = json.load(open("raw/pr_races_speedhive_all.json"))["index"]

# RaceRecord race id -> event id (from compact dump)
rr_r2e = {}
txt = open("raw/racerecord_compact.txt", encoding="utf-8").read().split("\nRS\n")[1]
for line in txt.strip().splitlines():
    rid, eid = line.split("|")[:2]
    rr_r2e[int(rid)] = eid

import os
rx = json.load(open("stage_raceresult.json")) if os.path.exists("stage_raceresult.json") else []
rx_none = json.load(open("stage_raceresult_noresults.json")) if os.path.exists("stage_raceresult_noresults.json") else []
races = [dict(r, event_uid=f"SH-{r['source_event_id']}") for r in sh] + \
        [dict(r, event_uid=f"RR-{r['source_event_id']}") for r in rr] + \
        [dict(r, event_uid=f"RX-{r['source_event_id']}") for r in rx]

# known source date error: Sporthive lists the 2025 Lola 5k on 2025-12-04 (race weekend was Nov 7-9)
# hand-checked fixes for result lists that never state a distance (distance_overrides.csv)
_ov = {(o["event_uid"], o["race_name"]): o for o in csv.DictReader(open("distance_overrides.csv", encoding="utf-8"))}
_fixed = []
for r in races:
    o = _ov.get((r["event_uid"], r.get("race_name") or ""))
    if o:
        if o["action"] == "drop":
            continue
        if o["action"] == "sport":
            r["sport"] = r["distance_bucket"] = o["value"]
        if o["action"] == "distance":
            r["distance_m"] = float(o["value"])
            r["distance_bucket"] = dist_bucket(r["distance_m"], r["sport"])
    _fixed.append(r)
races = _fixed

for r in races:
    # Sembrando Vida ultra is a 5K + 60K event: its partial-distance lists (21K, 49K) belong to the 60K
    if re.search(r"(?i)ultra|60\s?k", r["event_name"]) and re.search(r"(?i)sembr", r["event_name"]) and (r["distance_m"] or 0) > 15000:
        r["distance_m"], r["distance_bucket"], r["sport"] = 60000, "Ultra (43K+)", "Running"
    if "lola" in r["event_name"].lower() and r["date"] == "2025-12-04":
        r["date"] = "2025-11-07"

# ---- cluster race-level records that describe the same real-world event
import difflib
from datetime import date as _d
meta = {}
for r in races:
    m = meta.setdefault(r["event_uid"], {"name": r["event_name"], "date": r["date"], "muni": r["municipality"], "fin": 0, "timer": r["timer"]})
    m["fin"] += r["finishers"]
    m["date"] = min(m["date"], r["date"])
# drop empty uploads (0 finishers in every race)
races = [r for r in races if meta[r["event_uid"]]["fin"] > 0]
meta = {u: m for u, m in meta.items() if m["fin"] > 0}

def _squash(n):
    from common import strip, _STOP
    import re as _r
    return "".join(t for t in strip(n).split() if t not in _STOP and not _r.fullmatch(r"\d+(ra|da|ta|ma|va|mo|vo|ro|do|to)?|20\d\d", t))

def similar(a, b):
    sqa, sqb = _squash(a), _squash(b)
    if sqa and sqb and (sqa == sqb or difflib.SequenceMatcher(None, sqa, sqb).ratio() >= 0.85):
        return True
    ka, kb = name_key(a), name_key(b)
    if ka and kb and len(ka & kb) / min(len(ka), len(kb)) >= 0.6:
        return True
    sa, sb = "".join(sorted(ka)), "".join(sorted(kb))
    return difflib.SequenceMatcher(None, " ".join(sorted(ka)), " ".join(sorted(kb))).ratio() >= 0.75 or (sa and sa == sb)

parent = {u: u for u in meta}
def find(u):
    while parent[u] != u:
        parent[u] = parent[parent[u]]; u = parent[u]
    return u
uids = sorted(meta, key=lambda u: meta[u]["date"])
for i, a in enumerate(uids):
    da = _d.fromisoformat(meta[a]["date"])
    for b in uids[i + 1:]:
        db = _d.fromisoformat(meta[b]["date"])
        if (db - da).days > 2:
            break
        if meta[a]["muni"] and meta[a]["muni"] == meta[b]["muni"] and similar(meta[a]["name"], meta[b]["name"]):
            parent[find(b)] = find(a)

clusters = defaultdict(list)
for u in meta:
    clusters[find(u)].append(u)
kept = []
REP = {}
MC_TIMED = set()
for rep, members in clusters.items():
    # per distance key, keep the member event whose total at that distance is largest (re-uploads -> max, not sum)
    tot = defaultdict(lambda: defaultdict(int))
    for r in races:
        if r["event_uid"] in members:
            k = (r["sport"], round((r["distance_m"] or 0) / 250))
            tot[k][r["event_uid"]] += r["finishers"]
    best = {k: max(v, key=v.get) for k, v in tot.items()}
    # representative = member with most finishers (prefer RaceRecord for richer stats on ties)
    # MiCarreraPR priority: its copy represents the event unless it has >10% fewer finishers than the best copy
    maxfin = max(meta[u]["fin"] for u in members)
    mc_ok = [u for u in members if meta[u].get("timer") == "MiCarreraPR" and meta[u]["fin"] >= 0.9 * maxfin]
    rep_uid = max(mc_ok or members, key=lambda u: (meta[u]["fin"], u.startswith("RR")))
    REP[rep] = rep_uid
    if any(meta[u].get("timer") == "MiCarreraPR" for u in members):
        MC_TIMED.add(rep_uid)
    for r in races:
        if r["event_uid"] in members:
            k = (r["sport"], round((r["distance_m"] or 0) / 250))
            if best[k] == r["event_uid"]:
                kept.append(dict(r, event_uid=rep_uid, _orig=r["event_uid"]))
alias = {u: REP[r] for r, m in clusters.items() for u in m}
print("race-level clusters merged:", sum(1 for m in clusters.values() if len(m) > 1))
races = kept

# ---- event table from race rows
ev = {}
for r in races:
    e = ev.setdefault(r["event_uid"], {
        "event_uid": r["event_uid"], "event_name": meta[r["event_uid"]]["name"], "date": r["date"],
        "municipality": r["municipality"], "location_raw": r["location_raw"], "source": r["source"],
        "timer": r["timer"], "is_trail": r["is_trail"], "modality": "In-person", "sports": set(),
        "distances": set(), "buckets": defaultdict(int), "finishers": 0, "men": 0, "women": 0,
        "results_available": True,
    })
    e["date"] = min(e["date"], r["date"]) if e["date"] and r["date"] else e["date"] or r["date"]
    e["sports"].add(r["sport"])
    if r["distance_m"]:
        e["distances"].add(round(r["distance_m"] / 1000, 2))
    e["buckets"][r["distance_bucket"]] += r["finishers"]
    e["finishers"] += r["finishers"]
    e["men"] += r["men"] or 0
    e["women"] += r["women"] or 0
    if r.get("is_virtual"):
        e["modality"] = "Hybrid (in-person + virtual)"

for u in MC_TIMED:
    if u in ev:
        ev[u]["timer"] = "MiCarreraPR"

# ---- attach MiCarreraPR archive cards (modality + events with no machine-readable results)
added = 0
for c in mc:
    uid = None
    if c["sporthive_ids"]:
        uid = next((alias[f"SH-{i}"] for i in c["sporthive_ids"] if f"SH-{i}" in alias), None)
    if not uid and c["rr_race_ids"]:
        uid = next((alias[f"RR-{rr_r2e[i]}"] for i in c["rr_race_ids"] if i in rr_r2e and f"RR-{rr_r2e[i]}" in alias), None)
    if not uid and c["rr_event_ids"]:
        uid = next((alias[f"RR-{i}"] for i in c["rr_event_ids"] if f"RR-{i}" in alias), None)
    if uid and uid in ev:
        if c["modality"] != "In-person":
            ev[uid]["modality"] = c["modality"]
        continue
    uid = f"MC-{c['date']}-{int(__import__('hashlib').md5(c['event_name'].encode()).hexdigest(), 16) % 10**6}"
    ev[uid] = {"event_uid": uid, "event_name": c["event_name"], "date": c["date"], "municipality": c["municipality"],
               "location_raw": c["location_raw"], "source": "MiCarreraPR archive", "timer": "MiCarreraPR",
               "is_trail": c["is_trail"], "modality": c["modality"], "sports": {c["sport"]}, "distances": set(),
               "buckets": {}, "finishers": None, "men": None, "women": None, "results_available": False}
    added += 1

# ---- RaceResult / RunSignup events whose results aren't published in a readable form
for i in rx_none:
    if not i.get("date"):
        continue
    uid = f"RX-{i['source_event_id']}"
    ev[uid] = {"event_uid": uid, "event_name": i["event_name"], "date": i["date"], "municipality": i["municipality"],
               "location_raw": i["location_raw"], "source": i["source"], "timer": i["timer"], "is_trail": False,
               "modality": "Virtual" if i.get("is_virtual") else "In-person", "sports": {i["sport"]}, "distances": set(),
               "buckets": {}, "finishers": None, "men": None, "women": None, "results_available": False}

# ---- Speedhive-only cycling events (Stick Sports etc.) — no finisher counts available
for i in idx:
    if i["sport"] != "Cycling":
        continue
    uid = f"SPD-{i['id']}"
    ev[uid] = {"event_uid": uid, "event_name": i["name"], "date": i["date"], "municipality": municipio(i["loc"], i["name"]),
               "location_raw": i["loc"], "source": "Speedhive", "timer": i["org"] or "Other (MyLaps)",
               "is_trail": False, "modality": "In-person", "sports": {"Cycling"}, "distances": set(), "buckets": {},
               "finishers": None, "men": None, "women": None, "results_available": False}

# ---- de-duplicate the same real-world event published on two platforms (within 2 days, same municipality, similar name)
from datetime import date as _dd
drop = set()
evl = sorted(ev.values(), key=lambda e: e["date"] or "")
for i, a in enumerate(evl):
    if not a["date"]:
        continue
    for b in evl[i + 1:]:
        if not b["date"]:
            continue
        if (_dd.fromisoformat(b["date"]) - _dd.fromisoformat(a["date"])).days > 2:
            break
        if a["event_uid"] in drop or b["event_uid"] in drop or a["municipality"] != b["municipality"] or not a["municipality"]:
            continue
        ka, kb = name_key(a["event_name"]), name_key(b["event_name"])
        sim = len(ka & kb) / max(1, min(len(ka), len(kb)))
        if sim >= 0.5 and a["source"] != b["source"]:
            keep, lose = (a, b) if (a["results_available"], a["finishers"] or 0) >= (b["results_available"], b["finishers"] or 0) else (b, a)
            # MiCarreraPR priority, unless its copy has no results or >10% fewer finishers
            if keep["timer"] != "MiCarreraPR" and lose["timer"] == "MiCarreraPR" and lose["results_available"] and (lose["finishers"] or 0) >= 0.9 * (keep["finishers"] or 0):
                keep, lose = lose, keep
            # an event MiCarreraPR lists (archive card without its own results) is MiCarreraPR-timed
            if lose["timer"] == "MiCarreraPR" and not lose["results_available"]:
                keep["timer"] = "MiCarreraPR"
            if lose["modality"] != "In-person":
                keep["modality"] = lose["modality"]
            drop.add(lose["event_uid"])
for u in drop:
    ev.pop(u)

import re as _re
cl_members = defaultdict(set)
for u, rep in alias.items():
    cl_members[rep].add(u)
dom = {}
for r in kept:
    dom.setdefault(r["_orig"], defaultdict(int))[r["distance_bucket"]] += r["finishers"]
for rep, mem in cl_members.items():
    if rep not in ev or len(mem) < 2 or len({meta[u]["date"] for u in mem}) < 2:
        continue
    doms = {max(dom[u], key=dom[u].get) for u in mem if u in dom}
    if len(doms) < 2:
        continue  # same race uploaded twice, not a multi-distance weekend
    nm = _re.sub(r"(?i)\b\d+(\.\d+)?\s?k\b(\s+race)?", "", ev[rep]["event_name"])
    nm = _re.sub(r"\s{2,}", " ", nm).strip(" -–")
    ev[rep]["event_name"] = nm if "weekend" in nm.lower() else nm + " Weekend"
    ev[rep]["multi_day"] = True

# ---- finalize
SPORT_ORDER = ["Triathlon", "Duathlon", "Swim", "Paddle", "Cycling", "Obstacle/Fitness", "Running"]
out = []
for e in ev.values():
    if not e["date"]:
        continue
    sports = e.pop("sports")
    e["sport"] = next((s for s in SPORT_ORDER if s in sports), "Running")
    if e["sport"] == "Obstacle/Fitness" and "Running" in sports:
        e["sport"] = "Running"  # a race weekend with a fitness side event is still a running event
    if e["sport"] == "Running" and e["is_trail"]:
        e["sport"] = "Trail running"
    b = e.pop("buckets")
    main = max(b, key=b.get) if b else None
    e["main_distance"] = main
    e["distance_groups"] = "|".join(k for k in b if b[k] > 0) if b else ""
    e["distances_km"] = ", ".join(f"{x:g}" for x in sorted(e.pop("distances")))
    e["is_virtual"] = e["modality"] == "Virtual"
    if e["is_virtual"]:
        e["municipality"] = "Virtual"
    e["has_virtual_option"] = e["modality"] != "In-person"
    e["year"] = int(e["date"][:4])
    e["month"] = int(e["date"][5:7])
    # source site: everything MiCarreraPR timed shows on MiCarreraPR's results archive
    e["source_site"] = "MiCarreraPR" if e["timer"] == "MiCarreraPR" else {"Sporthive": "Sporthive (other MyLaps timers)", "Speedhive": "Speedhive (MyLaps)"}.get(e["source"], e["source"])
    if e["men"] == 0 and e["women"] == 0:
        e["men"] = e["women"] = None
    out.append(e)

out.sort(key=lambda e: e["date"])
cols = ["event_uid", "date", "year", "month", "event_name", "municipality", "location_raw", "sport", "main_distance",
        "distances_km", "distance_groups", "finishers", "men", "women", "modality", "is_virtual", "has_virtual_option", "is_trail",
        "timer", "source", "source_site", "results_available"]
with open("data/pr_race_events.csv", "w", newline="", encoding="utf-8") as f:
    w = csv.DictWriter(f, fieldnames=cols, extrasaction="ignore")
    w.writeheader(); w.writerows(out)

keep = {e["event_uid"] for e in out}
rcols = ["event_uid", "date", "event_name", "municipality", "sport", "race_name", "distance_m", "distance_bucket",
         "finishers", "men", "women", "avg_speed_kmh", "avg_time", "median_time", "is_trail", "is_virtual", "timer", "source"]
races = [r for r in races if r["event_uid"] in keep]
virt = {e["event_uid"] for e in out if e["is_virtual"]}
for r in races:
    if r["event_uid"] in virt:
        r["municipality"] = "Virtual"
with open("data/pr_race_distances.csv", "w", newline="", encoding="utf-8") as f:
    w = csv.DictWriter(f, fieldnames=rcols, extrasaction="ignore")
    w.writeheader(); w.writerows(races)
json.dump({"events": out, "races": races}, open("stage_merged.json", "w"), ensure_ascii=False, default=str)
print("events", len(out), "races", len(races), "archive-only added", added, "dupes dropped", len(drop))
