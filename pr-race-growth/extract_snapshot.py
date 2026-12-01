"""Pull a crawl snapshot out of a saved browser tool result."""
import json, sys
raw = open(sys.argv[1]).read()
arr = json.loads(raw); txt = ''.join(x.get('text', '') for x in arr)
s = txt[txt.index('PRRX_BEGIN') + 10: txt.index('PRRX_END')]
try:
    d = json.loads(s)
except Exception:
    d = json.loads(json.loads('"' + s + '"'))
json.dump(d['recs'], open('raw/pr_races_raceresult.json', 'w'), ensure_ascii=False)
print('progress', d['prog'], '| records', len(d['recs']))
