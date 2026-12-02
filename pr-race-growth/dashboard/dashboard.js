(function () {
  window.PRR = {
    fmt: d3.format(','),
    pct: (v) => (v == null ? '—' : (v >= 0 ? '+' : '') + d3.format('.0%')(v)),
    SPORTS: ['Running', 'Trail running', 'Triathlon', 'Duathlon', 'Swim', 'Paddle', 'Cycling', 'Obstacle/Fitness'],
    BUCKETS: ['Kids/<1.5K', '<5K', '5K', '6–9K', '10K', '11–20K', 'Half (21K)', '22–41K', 'Marathon (42K)', 'Ultra (43K+)', 'Triathlon', 'Duathlon', 'Swim', 'Paddle', 'Cycling', 'Obstacle/Fitness', 'Unknown'],
    year: null,
    MODS: ['In-person', 'Hybrid', 'Virtual'],
    modOf: (e) => (e.modality && e.modality.startsWith('Hybrid') ? 'Hybrid' : e.modality || 'In-person'),
    has: (v, x) => (Array.isArray(v) ? v.length === 0 || v.includes(x) : !v || v === x),
    hasDist: (v, e) => {
      const picked = Array.isArray(v) ? v : v ? [v] : [];
      if (!picked.length) return true;
      const groups = String(e.distance_groups || e.main_distance || '').split('|');
      return groups.some((g) => picked.includes(g));
    },
    finOf: (distances, p) => {
      const picked = Array.isArray(p.dist) ? p.dist : p.dist ? [p.dist] : [];
      if (!picked.length) return (e) => (e.finishers === null || e.finishers === '' ? null : +e.finishers);
      const m = new Map();
      for (const r of distances) if (picked.includes(r.distance_bucket)) m.set(r.event_uid, (m.get(r.event_uid) || 0) + (+r.finishers || 0));
      return (e) => (m.has(e.event_uid) ? m.get(e.event_uid) : null);
    },
    MONTHS: [2023, 2024, 2025, 2026].flatMap((y) => Array.from({ length: y === 2026 ? 11 : 12 }, (_, i) => y + '-' + String(i + 1).padStart(2, '0'))),
    inRange: (e, p) => { const ym = String(e.date || '').slice(0, 7); return (!p.from || ym >= p.from) && (!p.to || ym <= p.to); },
    keep: (e, p, skip) => (skip === 'date' || PRR.inRange(e, p)) && PRR.has(p.sport, e.sport)
      && (skip === 'dist' || PRR.hasDist(p.dist, e))
      && (skip === 'mod' || PRR.has(p.mod, PRR.modOf(e))),
  };

  dash.calc('match_count', { inputs: ['events'], fn: (events) => { const p = dash.params(); return events.filter((e) => +e.year >= 2023 && PRR.keep(e, p)).length; } });

  dash.calc('by_modality', {
    inputs: ['events'],
    fn: (events) => {
      const p = dash.params();
      const out = [];
      for (const y of [2023, 2024, 2025, 2026]) {
        const r = events.filter((e) => +e.year === y && PRR.keep(e, p, 'mod'));
        for (const m of ['In-person', 'Hybrid', 'Virtual']) out.push({ year: y, modality: m, events: r.filter((e) => PRR.modOf(e) === m).length });
      }
      return out;
    },
  });

  dash.calc('yearly', {
    inputs: ['events', 'distances'],
    fn: (events, distances) => {
      const p = dash.params();
      const fin = PRR.finOf(distances, p);
      const ev = events.filter((e) => PRR.keep(e, p, 'date')).map((e) => ({ ...e, yr: +e.year, f: fin(e) })).filter((e) => e.yr >= 2023);
      return [2023, 2024, 2025, 2026].map((y) => {
        const r = ev.filter((e) => e.yr === y);
        const timed = r.filter((e) => e.f > 0).map((e) => e.f).sort((a, b) => a - b);
        const n = timed.length;
        const mid = n ? (n % 2 ? timed[(n - 1) / 2] : (timed[n / 2 - 1] + timed[n / 2]) / 2) : null;
        return {
          year: y, events: r.length, timed_events: n,
          finishes: timed.reduce((a, b) => a + b, 0), median_finishers: mid,
          municipalities: new Set(r.map((e) => e.municipality).filter((m) => m && m !== 'Virtual')).size,
          virtual: r.filter((e) => e.modality === 'Virtual').length,
          hybrid: r.filter((e) => e.modality && e.modality.startsWith('Hybrid')).length,
        };
      });
    },
  });

  dash.calc('ytd', {
    inputs: ['events', 'distances'],
    fn: (events, distances) => {
      const p = dash.params();
      const fin = PRR.finOf(distances, p);
      return [2023, 2024, 2025, 2026].map((y) => {
        const r = events.filter((e) => +e.year === y && +e.month <= 11 && PRR.keep(e, p, 'date'));
        return { year: y, events: r.length, finishes: r.reduce((a, e) => a + (fin(e) || 0), 0) };
      });
    },
  });

  dash.calc('ytd_change', {
    inputs: ['ytd'],
    fn: (ytd) => {
      const a = ytd.find((r) => r.year === 2025), b = ytd.find((r) => r.year === 2026);
      return ['events', 'finishes'].map((m) => ({ metric: m, y2025: a[m], y2026: b[m], pct: a[m] ? b[m] / a[m] - 1 : null }));
    },
  });

  dash.calc('by_sport', {
    inputs: ['events'],
    fn: (events) => {
      const p = dash.params();
      const out = [];
      for (const y of [2023, 2024, 2025, 2026]) {
        const r = events.filter((e) => +e.year === y && PRR.keep(e, p));
        for (const s of [...new Set(r.map((e) => e.sport))]) out.push({ year: y, sport: s, events: r.filter((e) => e.sport === s).length });
      }
      return out;
    },
  });

  dash.calc('by_dist', {
    inputs: ['distances', 'events'],
    fn: (distances, events) => {
      const p = dash.params();
      const ok = new Set(events.filter((e) => PRR.keep(e, p, 'dist')).map((e) => e.event_uid));
      const m = new Map();
      for (const r of distances) {
        const y = +String(r.date).slice(0, 4);
        if (y < 2023 || !ok.has(r.event_uid) || !PRR.has(p.dist, r.distance_bucket)) continue;
        const k = y + '|' + r.distance_bucket;
        m.set(k, (m.get(k) || 0) + (+r.finishers || 0));
      }
      return [...m].map(([k, v]) => ({ year: +k.split('|')[0], bucket: k.split('|')[1], finishes: v }));
    },
  });

  dash.calc('monthly', {
    inputs: ['events'],
    fn: (events) => {
      const p = dash.params();
      const ev = events.filter((e) => PRR.keep(e, p));
      const out = [];
      for (const y of [2023, 2024, 2025, 2026]) for (let mo = 1; mo <= 12; mo++) {
        const ym = y + '-' + String(mo).padStart(2, '0');
        if ((y === 2026 && mo > 11) || (p.from && ym < p.from) || (p.to && ym > p.to)) continue;
        out.push({ month: ym, year: y, mon: mo, events: ev.filter((e) => +e.year === y && +e.month === mo).length });
      }
      return out;
    },
  });

  dash.calc('munis', {
    inputs: ['events', 'distances'],
    fn: (events, distances) => {
      const p = dash.params();
      const fin = PRR.finOf(distances, p);
      const m = new Map();
      for (const e of events) {
        if (+e.year < 2023 || !e.municipality || e.municipality === 'Virtual' || !PRR.keep(e, p)) continue;
        const o = m.get(e.municipality) || { municipality: e.municipality, events: 0, finishes: 0 };
        o.events += 1; o.finishes += fin(e) || 0; m.set(e.municipality, o);
      }
      return [...m.values()].sort((a, b) => b.events - a.events || b.finishes - a.finishes).slice(0, 15);
    },
  });

  dash.calc('gender_facts', {
    inputs: ['distances', 'events'],
    fn: (distances, events) => {
      const p = dash.params();
      const ev = new Map(events.filter((e) => +e.year >= 2023 && PRR.keep(e, p, 'dist')).map((e) => [e.event_uid, e]));
      const rows = distances.filter((r) => ev.has(r.event_uid) && PRR.has(p.dist, r.distance_bucket));
      const split = rows.filter((r) => r.men !== null && r.men !== '' && r.women !== null && r.women !== '' && (+r.men + +r.women) > 0);
      const all = rows.reduce((a, r) => a + (+r.finishers || 0), 0);
      const sum = (rs, k) => rs.reduce((a, r) => a + (+r[k] || 0), 0);
      const share = (rs) => { const m = sum(rs, 'men'), w = sum(rs, 'women'); return m + w >= 50 ? w / (m + w) : null; };
      const g = new Map();
      for (const r of split) {
        const k = r.event_uid + '|' + r.distance_bucket;
        const o = g.get(k) || { name: r.event_name, year: String(r.date).slice(0, 4), men: 0, women: 0 };
        o.men += +r.men; o.women += +r.women; g.set(k, o);
      }
      const races = [...g.values()];
      const top = races.reduce((a, b) => (!a || b.women > a.women ? b : a), null);
      const fem = races.filter((r) => r.men + r.women >= 200).reduce((a, b) => (!a || b.women / (b.men + b.women) > a.women / (a.men + a.women) ? b : a), null);
      return [
        { fact: 'coverage', value: all ? sum(split, 'finishers') / all : null, label: '' },
        { fact: 'share', value: share(split), label: '' },
        { fact: 'fivek', value: share(split.filter((r) => r.distance_bucket === '5K')), label: '' },
        { fact: 'half', value: share(split.filter((r) => r.distance_bucket === 'Half (21K)')), label: '' },
        { fact: 'tri', value: share(split.filter((r) => r.sport === 'Triathlon')), label: '' },
        { fact: 'topwomen', value: top ? top.women : null, label: top ? (top.name.includes(top.year) ? top.name : top.name + ' ' + top.year) : '' },
        { fact: 'mostfem', value: fem ? fem.women / (fem.men + fem.women) : null, label: fem ? (fem.name.includes(fem.year) ? fem.name : fem.name + ' ' + fem.year) : '' },
      ];
    },
  });

  dash.calc('by_timer', {
    inputs: ['events'],
    fn: (events) => {
      const p = dash.params();
      const out = [];
      const srcOf = (e) => e.source_site || e.source || 'Unknown';
      for (const y of [2023, 2024, 2025, 2026]) {
        const r = events.filter((e) => +e.year === y && PRR.keep(e, p));
        for (const t of [...new Set(r.map(srcOf))]) out.push({ year: y, source: t, events: r.filter((e) => srcOf(e) === t).length });
      }
      return out;
    },
  });

  dash.calc('top_races', {
    inputs: ['distances', 'events'],
    fn: (distances, events) => {
      const p = dash.params();
      const evById = new Map(events.filter((e) => +e.year >= 2023 && PRR.keep(e, p, 'dist')).map((e) => [e.event_uid, e]));
      const g = new Map();
      for (const r of distances) {
        const e = evById.get(r.event_uid);
        if (!e || !(+r.finishers > 0)) continue;
        const b = r.distance_bucket;
        if (!PRR.has(p.dist, b) || !PRR.has(p.tdist, b)) continue;
        if (p.tyear && String(r.date).slice(0, 4) !== String(p.tyear)) continue;
        const k = r.event_uid + '|' + b;
        const o = g.get(k) || { race_key: k, date: r.date, race: r.event_name, distance: b, municipality: e.municipality || '', finishes: 0 };
        o.finishes += +r.finishers;
        if (r.date < o.date) o.date = r.date;
        g.set(k, o);
      }
      return [...g.values()].sort((a, b) => b.finishes - a.finishes).slice(0, 15);
    },
  });

  dash.calc('race_search', {
    inputs: ['events', 'distances'],
    fn: (events, distances) => {
      const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
      const words = norm(dash.params().q).split(/\s+/).filter(Boolean);
      if (!words.length) return [];
      const hits = events.filter((e) => +e.year >= 2023 && words.every((w) => norm(e.event_name + ' ' + e.municipality + ' ' + e.location_raw + ' ' + e.timer + ' ' + e.source_site).includes(w)))
        .sort((a, b) => String(b.date).localeCompare(String(a.date)));
      const ids = new Set(hits.slice(0, 25).map((e) => e.event_uid));
      const per = new Map();
      for (const r of distances) {
        if (!ids.has(r.event_uid)) continue;
        const m = per.get(r.event_uid) || new Map();
        m.set(r.distance_bucket, (m.get(r.distance_bucket) || 0) + (+r.finishers || 0));
        per.set(r.event_uid, m);
      }
      return hits.slice(0, 25).map((e) => ({
        event_uid: e.event_uid, date: e.date, name: e.event_name, municipality: e.municipality, sport: e.sport, modality: PRR.modOf(e),
        finishers: e.finishers === '' || e.finishers == null ? null : +e.finishers,
        men: e.men === '' || e.men == null ? null : +e.men, women: e.women === '' || e.women == null ? null : +e.women,
        timer: e.timer, source: e.source_site || e.source,
        distances: [...(per.get(e.event_uid) || new Map())].sort((a, b) => PRR.BUCKETS.indexOf(a[0]) - PRR.BUCKETS.indexOf(b[0])).map(([k, v]) => k + ': ' + PRR.fmt(v)).join(' · '),
        total_matches: hits.length,
      }));
    },
  });

  dash.calc('years', { inputs: ['events'], fn: (events) => [...new Set(events.map((e) => +e.year).filter((y) => y >= 2023))].sort((a, b) => b - a).map((y) => ({ year: y })) });

  // palette and theme
  PRR.COLORS = d3.range(1, 13).map((i) => 'var(--prr-c' + i + ')');
  PRR.PRIMARY = 'var(--prr-primary)';
  PRR.yearColor = (yr) => 'var(--prr-y' + yr + ', var(--prr-primary))';
  PRR.pick = null;
  try { const s = localStorage.getItem('prr-mode'); if (s === 'light' || s === 'dark') PRR.pick = s; } catch (e) {}
  PRR.isDark = () => { const el = document.querySelector('.prr'); return !!(el && el.classList.contains('prr-dark')); };
  PRR.theme = () => {
    const dark = PRR.pick === 'dark';
    const changed = PRR.isDark() !== dark;
    document.querySelectorAll('.prr').forEach((el) => el.classList.toggle('prr-dark', dark));
    if (changed && window.dash) ['ch_sport', 'lg_sport', 'ch_dist', 'lg_dist', 'ch_mod', 'lg_mod', 'ch_timer', 'lg_timer'].forEach((n) => dash.draw(n));
    document.querySelectorAll('.prr-mode').forEach((b) => b.setAttribute('aria-pressed', String((b.dataset.mode === 'dark') === dark)));
  };
  document.querySelectorAll('.prr-mode').forEach((b) => b.addEventListener('click', () => {
    PRR.pick = b.dataset.mode;
    try { localStorage.setItem('prr-mode', PRR.pick); } catch (e) {}
    PRR.theme();
  }));

  PRR.tip = (el) => {
    let t = el.querySelector('.prr-tip');
    if (!t) { t = document.createElement('div'); t.className = 'prr-tip'; t.hidden = true; el.appendChild(t); }
    return {
      show(ev, lines) {
        t.replaceChildren(...lines.map(([b, s]) => { const d = document.createElement('div'); if (b) { const bb = document.createElement('b'); bb.textContent = b; d.appendChild(bb); } if (s) d.appendChild(document.createTextNode((b ? ' ' : '') + s)); return d; }));
        t.hidden = false;
        const r = el.getBoundingClientRect();
        let x = ev.clientX - r.left + 12; const y = ev.clientY - r.top + 12;
        if (x + t.offsetWidth > r.width) x = Math.max(0, ev.clientX - r.left - t.offsetWidth - 12);
        t.style.left = x + 'px'; t.style.top = y + 'px';
      },
      hide() { t.hidden = true; },
    };
  };

  PRR.fail = (el, d) => {
    if (d.status === 'error') { const p = document.createElement('p'); p.className = 'prr-err'; p.textContent = 'This data failed to load.'; el.replaceChildren(p); return true; }
    if (d.status !== 'ok') { el.replaceChildren(); el.textContent = '—'; return true; }
    return false;
  };

  PRR.SEQ_STOPS = {
    light: ['#004B23', '#007200', '#38B000', '#70E000', '#9EF01A', '#CCFF33', '#B7C9B3'],
    dark: ['#006400', '#008000', '#38B000', '#70E000', '#9EF01A', '#CCFF33', '#D9E4D7'],
  };
  PRR.seq = (n) => {
    const stops = PRR.SEQ_STOPS[PRR.isDark() ? 'dark' : 'light'];
    if (n <= 1) return [stops[0]];
    return d3.quantize(d3.piecewise(d3.interpolateRgb, stops), n);
  };
  PRR.sportView = 'bars';
  PRR.distView = 'lines';
  PRR.byVolume = (rows, keyField, valueField, order) => {
    const t = new Map();
    rows.forEach((r) => t.set(r[keyField], (t.get(r[keyField]) || 0) + (+r[valueField] || 0)));
    return order.filter((k) => t.has(k)).sort((a, b) => t.get(b) - t.get(a));
  };

  PRR.stacked = (el, rows, keyField, order, valueField, valueLabel, palette) => {
    el.replaceChildren();
    const keys = order.filter((k) => rows.some((r) => r[keyField] === k));
    const years = [2023, 2024, 2025, 2026];
    const wide = years.map((y) => { const o = { year: y }; keys.forEach((k) => { const r = rows.find((x) => x.year === y && x[keyField] === k); o[k] = r ? r[valueField] : 0; }); return o; });
    const tot = (d) => keys.reduce((a, k) => a + d[k], 0);
    const series = d3.stack().keys(keys)(wide);
    const W = el.clientWidth || 320, H = 260, m = { t: 18, r: 8, b: 26, l: 8 };
    const svg = d3.select(el).append('svg').attr('viewBox', `0 0 ${W} ${H}`).attr('role', 'img').attr('aria-label', `${valueLabel} per year, 2023 to 2026, stacked by ${keyField}`);
    const max = d3.max(wide, tot) || 1;
    const yS = d3.scaleLinear().domain([0, max * 1.12]).range([H - m.b, m.t]);
    const ticks = yS.ticks(4);
    const labels = svg.append('g').selectAll('text').data(ticks).join('text').attr('class', 'prr-axis').attr('x', 0).attr('y', (t) => yS(t) + 4).text((t) => d3.format('~s')(t));
    let lw = 0; labels.each(function () { lw = Math.max(lw, this.getComputedTextLength()); });
    m.l = lw + 8;
    svg.insert('g', ':first-child').selectAll('line').data(ticks).join('line').attr('x1', m.l).attr('x2', W - m.r).attr('y1', (t) => yS(t)).attr('y2', (t) => yS(t)).style('stroke', 'var(--cds-chart-grid)');
    const xS = d3.scaleBand().domain(years).range([m.l, W - m.r]).padding(0.28);
    const pal = palette || PRR.COLORS;
    const col = (k) => pal[keys.indexOf(k) % pal.length];
    const tip = PRR.tip(el);
    svg.append('g').selectAll('g').data(series).join('g').style('fill', (s) => col(s.key)).style('stroke', 'var(--color-panel)').style('stroke-width', 1)
      .selectAll('rect').data((s) => s.map((d) => ({ d, key: s.key }))).join('rect')
      .attr('x', (o) => xS(o.d.data.year)).attr('width', xS.bandwidth())
      .attr('y', (o) => yS(o.d[1])).attr('height', (o) => Math.max(0, yS(o.d[0]) - yS(o.d[1])))
      .on('pointermove', (ev, o) => tip.show(ev, [[String(o.d.data.year) + (o.d.data.year === 2026 ? ' (to Nov 29)' : ''), ''], [o.key + ':', PRR.fmt(o.d.data[o.key])], ['Total:', PRR.fmt(tot(o.d.data))]]))
      .on('pointerleave', () => tip.hide());
    svg.append('g').selectAll('text').data(wide).join('text')
      .attr('x', (d) => xS(d.year) + xS.bandwidth() / 2).attr('y', (d) => yS(tot(d)) - 5)
      .attr('text-anchor', 'middle').style('fill', 'var(--color-fg)').style('font-size', 'var(--cds-font-size-caption)').style('font-family', 'var(--prr-body)')
      .text((d) => (tot(d) >= 10000 ? d3.format('.3~s')(tot(d)).replace('k', 'K') : PRR.fmt(tot(d))));
    svg.append('g').selectAll('text').data(years).join('text').attr('class', 'prr-axis')
      .attr('x', (y) => xS(y) + xS.bandwidth() / 2).attr('y', H - 6).attr('text-anchor', 'middle').text((y) => (y === 2026 ? '2026*' : String(y)));
    el.appendChild(el.querySelector('.prr-tip'));
  };

  PRR.lines = (el, rows, keyField, keys, valueField, valueLabel, palette) => {
    el.replaceChildren();
    const years = [2023, 2024, 2025, 2026];
    const val = (k, y) => { const r = rows.find((x) => x.year === y && x[keyField] === k); return r ? +r[valueField] : 0; };
    const W = el.clientWidth || 320, H = 260, m = { t: 18, r: 14, b: 26, l: 8 };
    const svg = d3.select(el).append('svg').attr('viewBox', `0 0 ${W} ${H}`).attr('role', 'img').attr('aria-label', `${valueLabel} per year, 2023 to 2026, one shaded line per ${keyField}`);
    const max = d3.max(keys, (k) => d3.max(years, (y) => val(k, y))) || 1;
    const yS = d3.scaleLinear().domain([0, max * 1.12]).range([H - m.b, m.t]);
    const ticks = yS.ticks(4);
    const labels = svg.append('g').selectAll('text').data(ticks).join('text').attr('class', 'prr-axis').attr('x', 0).attr('y', (t) => yS(t) + 4).text((t) => d3.format('~s')(t));
    let lw = 0; labels.each(function () { lw = Math.max(lw, this.getComputedTextLength()); });
    m.l = lw + 8;
    svg.insert('g', ':first-child').selectAll('line').data(ticks).join('line').attr('x1', m.l).attr('x2', W - m.r).attr('y1', (t) => yS(t)).attr('y2', (t) => yS(t)).style('stroke', 'var(--cds-chart-grid)');
    const xS = d3.scalePoint().domain(years).range([m.l + 18, W - m.r - 18]);
    const col = (k) => palette[keys.indexOf(k) % palette.length];
    let k0 = null;
    const area = d3.area().x((y) => xS(y)).y0(yS(0)).y1((y) => yS(val(k0, y)));
    const g = svg.append('g');
    for (const k of keys) {
      k0 = k;
      g.append('path').attr('d', area(years)).style('fill', col(k)).style('fill-opacity', 0.16);
      g.append('path').attr('d', d3.line().x((y) => xS(y)).y((y) => yS(val(k, y)))(years)).attr('fill', 'none').style('stroke', col(k)).attr('stroke-width', 2.25).attr('stroke-linejoin', 'round');
      g.append('g').selectAll('circle').data(years).join('circle').attr('cx', (y) => xS(y)).attr('cy', (y) => yS(val(k, y))).attr('r', 3.25)
        .style('fill', col(k)).style('stroke', 'var(--color-panel)').attr('stroke-width', 1.25);
    }
    svg.append('g').selectAll('text').data(years).join('text').attr('class', 'prr-axis').attr('x', (y) => xS(y)).attr('y', H - 6).attr('text-anchor', 'middle').text((y) => (y === 2026 ? '2026*' : String(y)));
    const tip = PRR.tip(el);
    const guide = svg.append('line').attr('y1', m.t).attr('y2', H - m.b).style('stroke', 'var(--cds-chart-reference)').attr('opacity', 0);
    svg.append('rect').attr('x', m.l).attr('y', m.t).attr('width', W - m.l - m.r).attr('height', H - m.t - m.b).attr('fill', 'transparent')
      .on('pointermove', (ev) => {
        const [px] = d3.pointer(ev);
        const y = years.reduce((a, b) => (Math.abs(xS(b) - px) < Math.abs(xS(a) - px) ? b : a));
        guide.attr('x1', xS(y)).attr('x2', xS(y)).attr('opacity', 1);
        tip.show(ev, [[String(y) + (y === 2026 ? ' (to Nov 29)' : ''), ''], ...keys.map((k) => [k + ':', PRR.fmt(val(k, y))])]);
      })
      .on('pointerleave', () => { tip.hide(); guide.attr('opacity', 0); });
    el.appendChild(el.querySelector('.prr-tip'));
  };

  PRR.legend = (el, keys, colorOf) => {
    el.replaceChildren(...keys.map((k, i) => { const s = document.createElement('span'); const sw = document.createElement('i'); sw.style.background = colorOf ? colorOf(k) : PRR.COLORS[i % PRR.COLORS.length]; s.append(sw, document.createTextNode(k)); return s; }));
  };

  // headline numbers
  const cell = (id, where, field) => { const d = dash.data(id); if (d.status !== 'ok' || !d.data) return null; const r = d.data.find(where); return r ? r[field] : null; };
  const txt = (name, id, where, field, f) => dash.draw(name, (el) => {
    const d = dash.data(id);
    if (d.status === 'loading') return;
    el.classList.remove('dash-skeleton');
    const v = cell(id, where, field);
    el.textContent = v == null ? '—' : f(v);
  });
  const N = PRR.fmt;
  const sh = (v) => (v >= 100000 ? d3.format('.3s')(v).replace('k', 'K') : PRR.fmt(Math.round(v)));
  txt('ev23', 'yearly', (r) => r.year === 2023, 'events', N);
  txt('ev25', 'yearly', (r) => r.year === 2025, 'events', N);
  txt('fin23', 'yearly', (r) => r.year === 2023, 'finishes', N);
  txt('fin25', 'yearly', (r) => r.year === 2025, 'finishes', N);
  txt('ev26', 'ytd', (r) => r.year === 2026, 'events', N);
  txt('ytdpct', 'ytd_change', (r) => r.metric === 'events', 'pct', PRR.pct);
  txt('k_ev', 'ytd', (r) => r.year === 2026, 'events', N);
  txt('k_ev25', 'ytd', (r) => r.year === 2025, 'events', N);
  txt('k_fin', 'ytd', (r) => r.year === 2026, 'finishes', sh);
  txt('k_fin25', 'ytd', (r) => r.year === 2025, 'finishes', sh);
  txt('k_med', 'yearly', (r) => r.year === 2025, 'median_finishers', (v) => N(Math.round(v)));
  txt('k_med23', 'yearly', (r) => r.year === 2023, 'median_finishers', (v) => N(Math.round(v)));
  txt('k_mun', 'yearly', (r) => r.year === 2026, 'municipalities', N);
  txt('k_mun23', 'yearly', (r) => r.year === 2023, 'municipalities', N);
  txt('k_vir', 'yearly', (r) => r.year === 2026, 'virtual', N);
  txt('k_hyb', 'yearly', (r) => r.year === 2026, 'hybrid', N);
  for (const [name, metric] of [['k_evpct', 'events'], ['k_finpct', 'finishes']]) {
    dash.draw(name, (el) => {
      const v = cell('ytd_change', (r) => r.metric === metric, 'pct');
      el.textContent = PRR.pct(v);
      el.className = v == null ? '' : v >= 0 ? 'prr-up' : 'prr-down';
    });
  }

  // charts
  dash.draw('ch_sport', (el) => {
    const d = dash.data('by_sport');
    if (PRR.fail(el, d)) return;
    const keys = PRR.byVolume(d.data, 'sport', 'events', PRR.SPORTS);
    if (PRR.sportView === 'lines') PRR.lines(el, d.data, 'sport', keys, 'events', 'Events', PRR.seq(keys.length));
    else PRR.stacked(el, d.data, 'sport', keys, 'events', 'Events', PRR.seq(keys.length));
  });
  dash.draw('lg_sport', (el) => {
    const d = dash.data('by_sport');
    if (d.status !== 'ok') { el.replaceChildren(); return; }
    const keys = PRR.byVolume(d.data, 'sport', 'events', PRR.SPORTS), pal = PRR.seq(keys.length);
    PRR.legend(el, keys, (k) => pal[keys.indexOf(k)]);
  });
  document.querySelectorAll('.prr-vbtn').forEach((b) => b.addEventListener('click', () => {
    const c = b.dataset.chart || 'sport';
    PRR[c + 'View'] = b.dataset.view;
    document.querySelectorAll('.prr-vbtn[data-chart="' + c + '"]').forEach((o) => o.setAttribute('aria-pressed', String(o.dataset.view === PRR[c + 'View'])));
    dash.draw('ch_' + c);
  }));
  dash.draw('ch_dist', (el) => {
    const d = dash.data('by_dist');
    if (PRR.fail(el, d)) return;
    const keys = PRR.byVolume(d.data, 'bucket', 'finishes', PRR.BUCKETS);
    if (PRR.distView === 'bars') PRR.stacked(el, d.data, 'bucket', keys, 'finishes', 'Finishes', PRR.seq(keys.length));
    else PRR.lines(el, d.data, 'bucket', keys, 'finishes', 'Finishes', PRR.seq(keys.length));
  });
  dash.draw('lg_dist', (el) => {
    const d = dash.data('by_dist');
    if (d.status !== 'ok') { el.replaceChildren(); return; }
    const keys = PRR.byVolume(d.data, 'bucket', 'finishes', PRR.BUCKETS), pal = PRR.seq(keys.length);
    PRR.legend(el, keys, (k) => pal[keys.indexOf(k)]);
  });

  PRR.modPal = (keys) => { const base = keys.filter((k) => k !== 'Hybrid'), s = PRR.seq(base.length); return keys.map((k) => (k === 'Hybrid' ? 'var(--prr-hl)' : s[base.indexOf(k)])); };
  dash.draw('ch_mod', (el) => {
    const d = dash.data('by_modality');
    if (PRR.fail(el, d)) return;
    const keys = PRR.byVolume(d.data, 'modality', 'events', PRR.MODS);
    PRR.stacked(el, d.data, 'modality', keys, 'events', 'Events', PRR.modPal(keys));
  });
  dash.draw('lg_mod', (el) => {
    const d = dash.data('by_modality');
    if (d.status !== 'ok') { el.replaceChildren(); return; }
    const keys = PRR.byVolume(d.data, 'modality', 'events', PRR.MODS), pal = PRR.modPal(keys);
    PRR.legend(el, keys, (k) => pal[keys.indexOf(k)]);
  });

  const timerOrder = (rows) => { const t = new Map(); rows.forEach((r) => t.set(r.source, (t.get(r.source) || 0) + r.events)); return [...t].sort((a, b) => b[1] - a[1]).map(([k]) => k); };
  dash.draw('ch_timer', (el) => {
    const d = dash.data('by_timer');
    if (PRR.fail(el, d)) return;
    const keys = timerOrder(d.data);
    PRR.stacked(el, d.data, 'source', keys, 'events', 'Events', PRR.seq(keys.length));
  });
  dash.draw('lg_timer', (el) => {
    const d = dash.data('by_timer');
    if (d.status !== 'ok') { el.replaceChildren(); return; }
    const keys = timerOrder(d.data), pal = PRR.seq(keys.length);
    PRR.legend(el, keys, (k) => pal[keys.indexOf(k)]);
  });

  // fun facts
  const gf = (fact, field) => { const d = dash.data('gender_facts'); if (d.status !== 'ok' || !d.data) return null; const r = d.data.find((x) => x.fact === fact); return r ? r[field] : null; };
  const pct0 = d3.format('.0%');
  for (const [name, fact, fmt] of [['gf_cov', 'coverage', pct0], ['gf_share', 'share', pct0], ['gf_5k', 'fivek', pct0], ['gf_half', 'half', pct0], ['gf_tri', 'tri', pct0], ['gf_top', 'topwomen', (v) => PRR.fmt(v)], ['gf_fem', 'mostfem', pct0]]) {
    dash.draw(name, (el) => { const v = gf(fact, 'value'); el.textContent = v == null ? '—' : fmt(v); });
  }
  dash.draw('gf_top_l', (el) => { el.textContent = gf('topwomen', 'label') || '—'; });
  dash.draw('gf_fem_l', (el) => { el.textContent = gf('mostfem', 'label') || '—'; });

  dash.draw('f_count', (el) => { const d = dash.data('match_count'); el.textContent = d.status === 'ok' && d.data != null ? PRR.fmt(d.data) : '—'; });

  // filters
  const asList = (v) => (Array.isArray(v) ? v : v ? [v] : []);
  const syncFilters = () => {
    const p = dash.params();
    document.querySelectorAll('.prr-ms').forEach((ms) => {
      const picked = asList(p[ms.dataset.param]);
      ms.querySelectorAll('input[type=checkbox]').forEach((cb) => { cb.checked = picked.includes(cb.value); });
    });
  };
  document.querySelectorAll('.prr-ms').forEach((ms) => {
    ms.addEventListener('change', () => {
      const vals = [...ms.querySelectorAll('input[type=checkbox]')].filter((cb) => cb.checked).map((cb) => cb.value);
      dash.setParams({ [ms.dataset.param]: vals });
    });
  });
  document.addEventListener('click', (ev) => {
    document.querySelectorAll('.prr-ms').forEach((ms) => { if (ms.open && !ms.contains(ev.target)) ms.open = false; });
  });
  const M = PRR.MONTHS, last = M.length - 1;
  const paintFill = (a, b) => document.querySelectorAll('#range-fill').forEach((f) => { f.style.left = (a / last) * 100 + '%'; f.style.right = (100 - (b / last) * 100) + '%'; });
  const syncRange = () => {
    const p = dash.params();
    const a = Math.max(0, M.indexOf(p.from)), bi = M.indexOf(p.to), b = bi < 0 ? last : bi;
    document.querySelectorAll('#r-from').forEach((i) => { if (document.activeElement !== i) i.value = a; });
    document.querySelectorAll('#r-to').forEach((i) => { if (document.activeElement !== i) i.value = b; });
    paintFill(a, b);
  };
  let rangeFrame = 0;
  const onRange = (which) => () => {
    const from = document.querySelector('#r-from'), to = document.querySelector('#r-to');
    if (!from || !to) return;
    let a = +from.value, b = +to.value;
    if (a > b) { if (which === 'from') { a = b; from.value = a; } else { b = a; to.value = b; } }
    paintFill(a, b);
    cancelAnimationFrame(rangeFrame);
    rangeFrame = requestAnimationFrame(() => dash.setParams({ from: M[a], to: M[b] }));
  };
  document.querySelectorAll('#r-from').forEach((i) => i.addEventListener('input', onRange('from')));
  document.querySelectorAll('#r-to').forEach((i) => i.addEventListener('input', onRange('to')));
  document.querySelectorAll('#r-from').forEach((i) => i.addEventListener('pointerdown', () => { i.style.zIndex = 2; document.querySelectorAll('#r-to').forEach((t) => { t.style.zIndex = 1; }); }));
  document.querySelectorAll('#r-to').forEach((i) => i.addEventListener('pointerdown', () => { i.style.zIndex = 2; document.querySelectorAll('#r-from').forEach((t) => { t.style.zIndex = 1; }); }));

  dash.draw('range_label', (el) => {
    const p = dash.params();
    const f = d3.utcFormat('%b %Y'), parse = d3.utcParse('%Y-%m');
    const a = parse(p.from || M[0]), b = parse(p.to || M[last]);
    el.textContent = a && b ? (+a === +b ? f(a) : f(a) + ' – ' + f(b)) : '—';
  });

  document.querySelectorAll('#f-reset').forEach((b) => b.addEventListener('click', () => { dash.resetParams(); syncFilters(); syncRange(); }));
  dash.onData(() => { PRR.theme(); syncFilters(); syncRange(); });

  const LABELS = {
    sport: ['All race types', { Running: 'Road running', Swim: 'Open-water swim', Paddle: 'Paddle / SUP', 'Obstacle/Fitness': 'Obstacle / fitness' }],
    dist: ['All distances', { 'Kids/<1.5K': 'Kids', '<5K': 'Under 5K', 'Half (21K)': 'Half', 'Marathon (42K)': 'Marathon', 'Ultra (43K+)': 'Ultra' }],
    mod: ['All formats', {}],
    tdist: ['All distances', { 'Kids/<1.5K': 'Kids', '<5K': 'Under 5K', 'Half (21K)': 'Half', 'Marathon (42K)': 'Marathon', 'Ultra (43K+)': 'Ultra', Swim: 'Swim', Paddle: 'Paddle' }],
  };
  for (const key of ['sport', 'dist', 'mod', 'tdist']) {
    dash.draw('ms_' + key, (el) => {
      const picked = asList(dash.params()[key]);
      const [all, names] = LABELS[key];
      el.textContent = picked.length === 0 ? all : picked.length <= 2 ? picked.map((v) => names[v] || v).join(', ') : picked.length + ' selected';
    });
  }

  dash.draw('ch_month', (el) => {
    const d = dash.data('monthly');
    if (PRR.fail(el, d)) return;
    el.replaceChildren();
    const years = [...new Set(d.data.map((r) => r.year))].sort();
    if (!years.length) { const p0 = document.createElement('p'); p0.className = 'prr-sub'; p0.textContent = 'No months in the selected range.'; el.appendChild(p0); return; }
    const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const W = el.clientWidth || 320, H = 250, m = { t: 12, r: 12, b: 24, l: 30 };
    const svg = d3.select(el).append('svg').attr('viewBox', `0 0 ${W} ${H}`).attr('role', 'img').attr('aria-label', 'Events per month, one line per year, ' + years.join(', '));
    const x = d3.scalePoint().domain(d3.range(1, 13)).range([m.l, W - m.r]).padding(0.3);
    const y = d3.scaleLinear().domain([0, (d3.max(d.data, (r) => r.events) || 1) * 1.1]).nice().range([H - m.b, m.t]);
    svg.append('g').attr('transform', `translate(${m.l},0)`).call(d3.axisLeft(y).ticks(4).tickSize(-(W - m.l - m.r))).call((g) => g.select('.domain').remove());
    const step = W < 420 ? 2 : 1;
    svg.append('g').attr('transform', `translate(0,${H - m.b})`).call(d3.axisBottom(x).tickValues(d3.range(1, 13).filter((i) => (i - 1) % step === 0)).tickFormat((i) => MON[i - 1]));
    for (const yr of years) {
      const rows = d.data.filter((r) => r.year === yr).sort((a, b) => a.mon - b.mon);
      svg.append('path').datum(rows).attr('fill', 'none').style('stroke', PRR.yearColor(yr)).attr('stroke-width', yr === years[years.length - 1] ? 2.5 : 1.75)
        .attr('d', d3.line().x((r) => x(r.mon)).y((r) => y(r.events)));
      svg.append('g').selectAll('circle').data(rows).join('circle').attr('cx', (r) => x(r.mon)).attr('cy', (r) => y(r.events)).attr('r', 2.5).style('fill', PRR.yearColor(yr));
    }
    const tip = PRR.tip(el);
    const guide = svg.append('line').attr('y1', m.t).attr('y2', H - m.b).style('stroke', 'var(--cds-chart-reference)').attr('opacity', 0);
    svg.append('rect').attr('x', m.l).attr('y', m.t).attr('width', W - m.l - m.r).attr('height', H - m.t - m.b).attr('fill', 'transparent')
      .on('pointermove', (ev) => {
        const [px] = d3.pointer(ev);
        const mon = d3.range(1, 13).reduce((a, b) => (Math.abs(x(b) - px) < Math.abs(x(a) - px) ? b : a));
        guide.attr('x1', x(mon)).attr('x2', x(mon)).attr('opacity', 1);
        tip.show(ev, [[MON[mon - 1], ''], ...years.map((yr) => { const r = d.data.find((q) => q.year === yr && q.mon === mon); return [yr + ':', r ? PRR.fmt(r.events) : '—']; })]);
      })
      .on('pointerleave', () => { tip.hide(); guide.attr('opacity', 0); });
  });
  dash.draw('lg_month', (el) => {
    const d = dash.data('monthly');
    if (d.status !== 'ok' || !d.data) { el.replaceChildren(); return; }
    PRR.legend(el, [...new Set(d.data.map((r) => r.year))].sort().map(String), (k) => PRR.yearColor(k));
  });

  // race search
  let qTimer = 0;
  document.querySelectorAll('#race-q').forEach((i) => i.addEventListener('input', () => {
    clearTimeout(qTimer);
    qTimer = setTimeout(() => dash.setParams({ q: i.value }), 200);
  }));
  dash.draw('search_results', (el) => {
    const d = dash.data('race_search');
    if (d.status === 'error') { const p = document.createElement('p'); p.className = 'prr-err'; p.textContent = 'This data failed to load.'; el.replaceChildren(p); return; }
    if (d.status !== 'ok' || !d.data) { el.replaceChildren(); return; }
    const msg = (t) => { const p = document.createElement('p'); p.className = 'prr-sub'; p.style.margin = '0'; p.textContent = t; return p; };
    if (!String(dash.params().q || '').trim()) { el.replaceChildren(); return; }
    if (!d.data.length) { el.replaceChildren(msg('No races match that search.')); return; }
    const total = d.data[0].total_matches;
    const head = msg(total > d.data.length ? `${PRR.fmt(total)} races match; showing the newest ${d.data.length}.` : `${PRR.fmt(total)} race${total === 1 ? '' : 's'} match.`);
    const fmtDate = (s) => { const dt = d3.utcParse('%Y-%m-%d')(s); return dt ? d3.utcFormat('%b %-d, %Y')(dt) : s; };
    el.replaceChildren(head, ...d.data.map((e) => {
      const card = document.createElement('div'); card.className = 'prr-hit';
      const nm = document.createElement('p'); nm.className = 'prr-hit-name'; nm.textContent = e.name;
      const meta = document.createElement('p'); meta.className = 'prr-hit-meta';
      meta.textContent = [fmtDate(e.date), e.municipality || '—', e.sport === 'Running' ? 'Road running' : e.sport, e.modality !== 'In-person' ? e.modality : null, 'Timer: ' + (e.timer === 'Timer not named (RaceResult)' ? 'not named' : e.timer), 'Source: ' + e.source].filter(Boolean).join(' · ');
      const dist = document.createElement('p'); dist.className = 'prr-hit-dist';
      if (e.distances) { const b = document.createElement('b'); b.textContent = e.distances; dist.appendChild(b); } else dist.textContent = 'No per-distance results published';
      if (e.men != null && e.women != null && e.men + e.women > 0) dist.append(document.createTextNode(` · ${PRR.fmt(e.women)} women, ${PRR.fmt(e.men)} men (${d3.format('.0%')(e.women / (e.men + e.women))} women)`));
      const fin = document.createElement('div'); fin.className = 'prr-hit-fin';
      const n = document.createElement('p'); n.className = 'n'; n.textContent = e.finishers ? PRR.fmt(e.finishers) : '—';
      const l = document.createElement('p'); l.className = 'l'; l.textContent = 'finishes';
      fin.append(n, l);
      card.append(nm, fin, meta, dist);
      return card;
    }));
  });

  dash.draw('ch_muni', (el) => {
    const d = dash.data('munis');
    if (PRR.fail(el, d)) return;
    el.replaceChildren();
    const rows = d.data;
    const W = el.clientWidth || 320, bh = 26, H = rows.length * bh + 6;
    const svg = d3.select(el).append('svg').attr('viewBox', `0 0 ${W} ${H}`).attr('role', 'img').attr('aria-label', 'Top 15 municipalities by number of events, 2023 to 2026');
    const lab = svg.append('g').selectAll('text').data(rows).join('text').attr('class', 'prr-axis').attr('y', (r, i) => i * bh + bh / 2 + 4).text((r) => r.municipality);
    let lw = 0; lab.each(function () { lw = Math.max(lw, this.getComputedTextLength()); });
    lab.attr('x', lw).attr('text-anchor', 'end');
    const x = d3.scaleLinear().domain([0, d3.max(rows, (r) => r.events) || 1]).range([0, Math.max(40, W - lw - 50)]);
    const tip = PRR.tip(el);
    svg.append('g').selectAll('rect').data(rows).join('rect').attr('x', lw + 8).attr('y', (r, i) => i * bh + 5).attr('height', bh - 10)
      .attr('width', (r) => x(r.events)).attr('rx', 2).style('fill', (r, i) => (i === 0 ? 'var(--prr-hl)' : PRR.PRIMARY))
      .on('pointermove', (ev, r) => tip.show(ev, [[r.municipality, ''], ['Events:', PRR.fmt(r.events)], ['Finishes:', PRR.fmt(r.finishes)]]))
      .on('pointerleave', () => tip.hide());
    svg.append('g').selectAll('text').data(rows).join('text').attr('x', (r) => lw + 12 + x(r.events)).attr('y', (r, i) => i * bh + bh / 2 + 4)
      .style('fill', 'var(--color-fg)').style('font-size', 'var(--cds-font-size-caption)').style('font-family', 'var(--prr-body)').text((r) => PRR.fmt(r.events));
    el.appendChild(el.querySelector('.prr-tip'));
  });

  dash.draw('yearsel', (sel) => {
    const g = dash.data('years');
    const opts = g.status === 'ok' ? g.data.map((r) => new Option(String(r.year), String(r.year))) : [];
    sel.replaceChildren(new Option('All years', ''), ...opts);
    sel.value = dash.params().tyear || '';
    sel.onchange = () => dash.setParams({ tyear: sel.value || '' });
  });

  dash.draw('tb_top', (tb) => {
    const d = dash.data('top_races');
    if (d.status === 'error') { const tr = document.createElement('tr'); const td = document.createElement('td'); td.colSpan = 5; td.className = 'prr-err'; td.textContent = 'This data failed to load.'; tr.appendChild(td); tb.replaceChildren(tr); return; }
    if (d.status !== 'ok' || !d.data) { tb.replaceChildren(); return; }
    if (!d.data.length) { const tr = document.createElement('tr'); const td = document.createElement('td'); td.colSpan = 5; td.className = 'prr-sub'; td.textContent = 'No races match these filters.'; tr.appendChild(td); tb.replaceChildren(tr); return; }
    tb.replaceChildren(...d.data.map((e, i) => {
      const tr = document.createElement('tr');
      if (i === 0) tr.className = 'prr-hl-row';
      const dt = d3.utcParse('%Y-%m-%d')(e.date);
      for (const [v, cls] of [[dt ? d3.utcFormat('%b %-d, %Y')(dt) : e.date, ''], [e.race, ''], [e.distance, ''], [e.municipality || '—', ''], [PRR.fmt(e.finishes), 'n']]) {
        const td = document.createElement('td'); td.textContent = v; if (cls) td.className = cls; tr.appendChild(td);
      }
      return tr;
    }));
  });

  // redraw charts when the container width changes
  let rz = 0;
  window.addEventListener('resize', () => { clearTimeout(rz); rz = setTimeout(() => dash.setParams({}), 200); });
})();
