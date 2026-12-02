/* Minimal stand-in for the Claude dashboard runtime, so the PR race dashboard runs on any web page.
   Provides dash.calc / dash.data / dash.draw / dash.params / dash.setParams / dash.resetParams / dash.onData,
   loading the two CSVs from GitHub. */
(function () {
  var BASE = (window.PRR_DATA_BASE || 'https://raw.githubusercontent.com/senencito/strava_visualizer/main/pr-race-growth/data/');
  var DEFAULTS = { sport: [], dist: [], mod: [], from: '2023-01', to: '2026-11', tdist: [], tyear: '', q: '' };
  var params = JSON.parse(JSON.stringify(DEFAULTS));
  var datasets = {}, status = 'loading', error = null;
  var calcs = {}, cache = {}, draws = {}, dataCbs = [], scheduled = false;

  function compute(name) {
    if (datasets[name]) return datasets[name];
    if (name in cache) return cache[name];
    var c = calcs[name];
    if (!c) throw new Error('Unknown calc ' + name);
    var args = (c.inputs || []).map(compute);
    return (cache[name] = c.fn.apply(null, args));
  }

  function runDraw(name) {
    var fn = draws[name];
    if (!fn) return;
    document.querySelectorAll('[data-draw="' + name + '"]').forEach(function (el) {
      try { fn(el); } catch (e) { console.error('draw ' + name, e); }
    });
  }

  function redrawAll() {
    scheduled = false;
    cache = {};
    Object.keys(draws).forEach(runDraw);
  }

  function schedule() {
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(redrawAll);
  }

  window.dash = {
    calc: function (name, spec) { calcs[name] = spec; },
    data: function (name) {
      if (status === 'loading') return { status: 'loading', data: null };
      if (status === 'error') return { status: 'error', data: null, error: error };
      try { return { status: 'ok', data: compute(name) }; } catch (e) { console.error(e); return { status: 'error', data: null, error: e }; }
    },
    draw: function (name, fn) {
      if (fn) { draws[name] = fn; if (status !== 'loading') runDraw(name); else runDraw(name); }
      else runDraw(name);
    },
    params: function () { return params; },
    setParams: function (p) { Object.assign(params, p); schedule(); },
    resetParams: function () { params = JSON.parse(JSON.stringify(DEFAULTS)); schedule(); },
    onData: function (cb) { dataCbs.push(cb); if (status === 'ok') cb(); },
  };

  Promise.all([d3.csv(BASE + 'pr_race_events.csv'), d3.csv(BASE + 'pr_race_distances.csv')])
    .then(function (r) {
      datasets.events = r[0];
      datasets.distances = r[1];
      status = 'ok';
      redrawAll();
      dataCbs.forEach(function (cb) { try { cb(); } catch (e) { console.error(e); } });
    })
    .catch(function (e) { status = 'error'; error = e; console.error('PR race data failed to load', e); redrawAll(); });
})();
