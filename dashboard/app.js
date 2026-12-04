// Token Radar v4: renders the ranked board, a filterable table, a per-protocol detail view with
// the model's own inputs, its confidence and its farm plan, the live-token comparables the model
// is priced from, and the peer-multiple table the model runs on. No network: every byte it shows
// is in data.js, loaded beside this page.
//
// Version 4 changes, against version 3:
//   - rows are OBJECTS with named fields, never positional arrays, and every sort key is a
//     FIELD NAME (SORT_FIELD maps a sort key to the row field it sorts by). There is no index
//     mapping anywhere in the producer or the renderer, so the V3 bug — rank sorted by the
//     total-cost column — cannot recur. The default sort is rank ascending (implied value
//     descending): the first row the page ever shows is #1;
//   - the value is the anchored hybrid: 0.8 x the guarded category multiple + 0.2 x the
//     fitted size curve, so the top of the board stays near the $552M flat anchor instead
//     of collapsing 3.7x the way the pure power law did;
//   - each row carries fitted extras: the odds (a descriptive base rate, never a forecast),
//     the expected value, a costed farm verdict (FARM / THIN / SKIP from the break-even
//     share), integrity flags, and a farm cost ledger (capital + gas, with the breakdown);
//   - an integrity strip above the board counts every flag across the board;
//   - farm steps and their costs come from data.js itself — the page never re-derives a
//     plan, so the page and the board cannot disagree.
// Cost and time figures in the farm plans are stated ASSUMPTIONS (capital tiers by TVL, gas
// per transaction by chain, 5-15 minutes per action), not snapshot data: the snapshot carries
// no gas price per chain and no points-page information, so no step claims either. A chain
// the gas table does not name shows gas "N/A" with a flag — never $0.00.
(function () {
  'use strict';
  var DATA = window.RADAR;
  var PAGE_SIZE = 25;
  var state = { q: '', cat: 'all', chain: 'all', watch: false, minTvl: 0, verdict: 'all', tab: 'pre', sort: 'rank', dir: 1, detail: null, page: 0 };

  // ---------- formatting ----------
  function fmtUsd(n) {
    if (n === null || n === undefined) return '—';
    var abs = Math.abs(n);
    if (abs >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (abs >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (abs >= 1e3) return '$' + (n / 1e3).toFixed(1) + 'K';
    return '$' + Math.round(n);
  }
  function fmtUsd2(n) {
    if (n === null || n === undefined) return 'N/A';
    return '$' + Number(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }
  function fmtPct(n) {
    if (n === null || n === undefined) return 'n/a';
    return (n >= 0 ? '+' : '') + n.toFixed(1) + '%';
  }
  function fmtRate(n) {
    if (n === null || n === undefined) return '—';
    return (n * 100).toFixed(1) + '%';
  }
  function fmtShare(n) {
    if (n === null || n === undefined) return '—';
    return (n * 100).toFixed(4) + '%';
  }
  function fmtAge(days) {
    if (days === null || days === undefined) return 'unknown';
    if (days >= 365) return (days / 365).toFixed(1) + 'y';
    return days + 'd';
  }
  function fmtMult(n) { return n.toFixed(3) + '×'; }
  function fmtConf(n) {
    if (n === null || n === undefined) return '—';
    return n.toFixed(2);
  }
  function esc(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  // ---------- tiny DOM helpers ----------
  function el(tag, attrs, children) {
    var node = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        var v = attrs[k];
        if (v === null || v === undefined || v === false) return;
        if (k === 'text') node.textContent = v;
        else if (k === 'html') node.innerHTML = v;
        else if (k.slice(0, 2) === 'on') node.addEventListener(k.slice(2), v);
        else if (k === 'class') node.className = v;
        else node.setAttribute(k, v);
      });
    }
    if (children) {
      if (!Array.isArray(children)) children = [children];
      children.forEach(function (c) {
        if (c === null || c === undefined || c === false) return;
        node.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
      });
    }
    return node;
  }

  // ---------- hash state ----------
  // A hash change replaces the whole state: a filter the new hash does not name is off, not
  // carried over from the hash before it (a stale detail stayed open on back/forward until this).
  function readHash() {
    state = { q: '', cat: 'all', chain: 'all', watch: false, minTvl: 0, verdict: 'all', tab: 'pre', sort: 'rank', dir: 1, detail: null, page: 0 };
    var h = location.hash.replace(/^#/, '');
    if (!h) return;
    h.split('&').forEach(function (part) {
      var kv = part.split('=');
      var k = kv[0], v = decodeURIComponent(kv[1] || '');
      if (k === 'q') state.q = v;
      else if (k === 'cat') state.cat = v;
      else if (k === 'chain') state.chain = v;
      else if (k === 'watch') state.watch = v === '1';
      else if (k === 'min') state.minTvl = parseInt(v, 10) || 0;
      else if (k === 'verdict') state.verdict = v;
      else if (k === 'tab') state.tab = v === 'live' ? 'live' : 'pre';
      else if (k === 'sort') state.sort = v;
      else if (k === 'dir') state.dir = v === '1' ? 1 : -1;
      else if (k === 'detail') state.detail = v || null;
      else if (k === 'page') state.page = Math.max(0, parseInt(v, 10) || 0);
    });
  }
  function writeHash() {
    var parts = [];
    if (state.q) parts.push('q=' + encodeURIComponent(state.q));
    if (state.cat !== 'all') parts.push('cat=' + encodeURIComponent(state.cat));
    if (state.chain !== 'all') parts.push('chain=' + encodeURIComponent(state.chain));
    if (state.watch) parts.push('watch=1');
    if (state.minTvl) parts.push('min=' + state.minTvl);
    if (state.verdict !== 'all') parts.push('verdict=' + state.verdict);
    if (state.tab === 'live') parts.push('tab=live');
    if (state.sort !== 'rank') parts.push('sort=' + state.sort);
    if (state.dir === -1) parts.push('dir=-1');
    if (state.detail) parts.push('detail=' + encodeURIComponent(state.detail));
    if (state.page) parts.push('page=' + state.page);
    history.replaceState(null, '', parts.length ? '#' + parts.join('&') : location.pathname + location.search);
  }

  // ---------- rows ----------
  // Every sort key maps to a NAMED ROW FIELD, never to a column index. The default sort is
  // rank ascending, which is implied value descending: the first row is always #1.
  var SORT_FIELD = { rank: 'rank', name: 'name', cat: 'category', tvl: 'tvl_usd', change: 'change_7d', age: 'age_days', peer: 'peer_multiple', conf: 'confidence', implied: 'implied_value_usd', odds: 'odds', ev: 'ev_usd' };
  function filteredRows() {
    var q = state.q.trim().toLowerCase();
    return DATA.rows.filter(function (r) {
      if (state.watch && !r.watchlist) return false;
      if (state.cat !== 'all' && (r.category || 'Other') !== state.cat) return false;
      if (state.chain !== 'all' && r.chains.indexOf(state.chain) < 0) return false;
      if (state.verdict !== 'all' && r.verdict !== state.verdict) return false;
      if (r.tvl_usd < state.minTvl) return false;
      if (q) {
        var hay = (r.name + ' ' + (r.category || '') + ' ' + r.chains.join(' ') + ' ' + r.slug).toLowerCase();
        if (hay.indexOf(q) < 0) return false;
      }
      return true;
    });
  }
  function sortedRows(list) {
    var field = SORT_FIELD[state.sort] || 'rank';
    var dir = state.dir;
    return list.slice().sort(function (a, b) {
      var av = a[field], bv = b[field];
      var d = 0;
      if (typeof av === 'string' || typeof bv === 'string') {
        var as = av === null || av === undefined ? '' : String(av);
        var bs = bv === null || bv === undefined ? '' : String(bv);
        d = as < bs ? -1 : as > bs ? 1 : 0;
      } else {
        d = (av === null || av === undefined ? -Infinity : av) - (bv === null || bv === undefined ? -Infinity : bv);
      }
      if (d === 0) d = a.rank - b.rank;
      return d * dir;
    });
  }
  function findRow(slug) {
    for (var i = 0; i < DATA.rows.length; i++) if (DATA.rows[i].slug === slug) return DATA.rows[i];
    return null;
  }

  // ---------- sections ----------
  function header() {
    return el('header', null, [
      el('div', { class: 'topbar' }, [
        el('div', { class: 'brand' }, [
          el('span', { class: 'mark', 'aria-hidden': 'true' }),
          el('h1', null, ['Token ', el('em', { text: 'Radar' })])
        ]),
        el('span', { class: 'tagline', text: 'Pre-token protocols, ranked by what their token would be worth' }),
        el('div', { class: 'top-meta' }, [
          el('span', null, ['Snapshot ', el('b', { text: DATA.as_of })]),
          el('span', null, ['Model ', el('b', { text: DATA.model_version })]),
          el('span', null, ['Source ', el('b', { text: 'DefiLlama public API' })])
        ])
      ]),
      el('p', { class: 'lede' }, [
        'Every protocol below ', el('b', { text: 'records no token' }),
        ' — the radar says what a token would be worth, and how to farm it. The value is a ',
        el('b', { text: 'comparables' }),
        ' price: TVL times a hybrid multiple — 0.8 × its category multiple (median shrunk toward the global, k=3, guarded so a median outside 0.05–2.00× carries no signal) + 0.2 × a size curve fitted on the snapshot\'s own live-token peers — adjusted for growth, age and chains. ',
        el('b', { text: 'Confidence' }),
        ' (0–1) never changes a rank. It never predicts whether or when a token is issued.'
      ]),
      el('div', { class: 'facts' }, [
        el('div', { class: 'fact' }, [el('span', { text: 'Protocols ranked' }), el('b', { text: String(DATA.board_size) })]),
        el('div', { class: 'fact' }, [el('span', { text: 'Watchlist covered' }), el('b', { text: DATA.watchlist_size + ' / ' + DATA.watchlist_size })]),
        el('div', { class: 'fact' }, [el('span', { text: 'Early finds below the floor' }), el('b', { text: String(DATA.early_size) })]),
        el('div', { class: 'fact' }, [el('span', { text: 'Live-token set aside' }), el('b', { text: String(DATA.live_size) })]),
        el('div', { class: 'fact' }, [el('span', { text: 'Global peer multiple' }), el('b', { text: fmtMult(DATA.global_multiple) })]),
        el('div', { class: 'fact' }, [el('span', { text: 'Median confidence' }), el('b', { text: fmtConf(DATA.median_confidence) })])
      ])
    ]);
  }

  function integrityStrip() {
    if (!DATA.extras) return el('div', { class: 'strip' }, [
      el('span', { class: 'tag', text: 'INTEGRITY' }),
      el('span', { text: 'Fitted extras are off in this configuration (A/B): no odds, verdicts or integrity flags are published.' })
    ]);
    var c = DATA.integrity_counts || {};
    function n(k) { return c[k] === undefined ? 0 : c[k]; }
    return el('div', { class: 'strip', id: 'integrity' }, [
      el('span', { class: 'tag', text: 'INTEGRITY — flags across the board' }),
      el('span', null, ['7d missing ', el('b', { text: String(n('7d')) })]),
      el('span', null, ['age missing ', el('b', { text: String(n('age')) })]),
      el('span', null, ['category missing ', el('b', { text: String(n('cat')) })]),
      el('span', null, ['thin peers ', el('b', { text: String(n('peer')) })]),
      el('span', null, ['global fallback ', el('b', { text: String(n('glob')) })]),
      el('span', null, ['near floor ', el('b', { text: String(n('floor')) })]),
      el('span', { class: n('gas') ? 'warn' : null }, ['gas N/A ', el('b', { text: String(n('gas')) })]),
      el('span', null, ['stale (age > 3y) ', el('b', { text: String(n('stale')) })])
    ]);
  }

  function controls() {
    var cats = Array.from(new Set(DATA.rows.map(function (r) { return r.category || 'Other'; }))).sort();
    var chains = Array.from(new Set(DATA.rows.reduce(function (a, r) { return a.concat(r.chains); }, []))).sort();
    var search = el('input', { type: 'search', id: 'q', placeholder: 'Search name or chain', value: state.q, 'aria-label': 'Search the board' });
    search.addEventListener('input', function () { state.q = search.value; state.page = 0; writeHash(); render(); });
    var catSel = el('select', { id: 'cat', 'aria-label': 'Category' }, [el('option', { value: 'all', text: 'All categories' })].concat(cats.map(function (c) {
      return el('option', { value: c, text: c, selected: c === state.cat ? 'selected' : null });
    })));
    catSel.addEventListener('change', function () { state.cat = catSel.value; state.page = 0; writeHash(); render(); });
    var chainSel = el('select', { id: 'chain', 'aria-label': 'Chain' }, [el('option', { value: 'all', text: 'All chains' })].concat(chains.map(function (c) {
      return el('option', { value: c, text: c, selected: c === state.chain ? 'selected' : null });
    })));
    chainSel.addEventListener('change', function () { state.chain = chainSel.value; state.page = 0; writeHash(); render(); });
    var minSel = el('select', { id: 'min', 'aria-label': 'Minimum TVL' }, [
      el('option', { value: '0', text: 'Any TVL' }),
      el('option', { value: '50000000', text: 'TVL $50M+' }),
      el('option', { value: '100000000', text: 'TVL $100M+' }),
      el('option', { value: '500000000', text: 'TVL $500M+' }),
      el('option', { value: '1000000000', text: 'TVL $1B+' })
    ]);
    minSel.value = String(state.minTvl);
    minSel.addEventListener('change', function () { state.minTvl = parseInt(minSel.value, 10) || 0; state.page = 0; writeHash(); render(); });
    var verdictSel = el('select', { id: 'verdict', 'aria-label': 'Farm verdict' }, [
      el('option', { value: 'all', text: 'Any verdict' }),
      el('option', { value: 'FARM', text: 'FARM' }),
      el('option', { value: 'THIN', text: 'THIN' }),
      el('option', { value: 'SKIP', text: 'SKIP' })
    ]);
    verdictSel.value = state.verdict;
    verdictSel.addEventListener('change', function () { state.verdict = verdictSel.value; state.page = 0; writeHash(); render(); });
    var watchBox = el('input', { type: 'checkbox', id: 'watch', checked: state.watch ? 'checked' : null });
    watchBox.addEventListener('change', function () { state.watch = watchBox.checked; state.page = 0; writeHash(); render(); });
    var preTab = el('button', { type: 'button', 'aria-pressed': state.tab === 'pre' ? 'true' : 'false', text: 'Pre-token board', onclick: function () { state.tab = 'pre'; state.page = 0; writeHash(); render(); } });
    var liveTab = el('button', { type: 'button', 'aria-pressed': state.tab === 'live' ? 'true' : 'false', text: 'Live-token comparables', onclick: function () { state.tab = 'live'; state.page = 0; writeHash(); render(); } });
    var shown = state.tab === 'pre' ? filteredRows().length + ' rows shown' : DATA.live.length + ' live-token protocols';
    return el('div', { class: 'controls' }, [
      el('div', { class: 'field' }, [el('span', { text: 'Search' }), search]),
      el('div', { class: 'field' }, [el('span', { text: 'Category' }), catSel]),
      el('div', { class: 'field' }, [el('span', { text: 'Chain' }), chainSel]),
      el('div', { class: 'field' }, [el('span', { text: 'Minimum TVL' }), minSel]),
      el('div', { class: 'field' }, [el('span', { text: 'Farm verdict' }), verdictSel]),
      el('label', { class: 'check', for: 'watch' }, [watchBox, 'Watchlist only']),
      el('div', { class: 'field' }, [el('span', { text: 'View' }), el('div', { class: 'tabs' }, [preTab, liveTab])]),
      el('span', { class: 'count', text: shown })
    ]);
  }

  function sortHeader(key, label, cls) {
    var arrow = state.sort === key ? (state.dir < 0 ? ' ▼' : ' ▲') : '';
    return el('th', { class: cls || null }, el('button', {
      type: 'button',
      onclick: function () { if (state.sort === key) state.dir = -state.dir; else { state.sort = key; state.dir = key === 'name' || key === 'cat' ? 1 : -1; } writeHash(); render(); }
    }, label + arrow));
  }

  function flagsCell(r) {
    if (!r.integrity) return el('td', { text: '—' });
    if (r.integrity.length === 0) return el('td', null, el('span', { class: 'flag clean', text: 'clean' }));
    return el('td', null, r.integrity.map(function (f) {
      return el('span', { class: 'flag' + ((f === 'peer' || f === 'glob' || f === 'gas') ? ' warn' : ''), text: f });
    }));
  }

  function verdictCell(r) {
    if (!r.verdict) return el('td', { text: '—' });
    var cls = r.verdict === 'FARM' ? 'farm' : r.verdict === 'THIN' ? 'thin' : 'skip';
    return el('td', null, el('span', { class: 'badge verdict ' + cls, text: r.verdict }));
  }

  function boardTable() {
    var list = sortedRows(filteredRows());
    var pages = Math.max(1, Math.ceil(list.length / PAGE_SIZE));
    if (state.page >= pages) state.page = pages - 1;
    var slice = list.slice(state.page * PAGE_SIZE, state.page * PAGE_SIZE + PAGE_SIZE);
    var body;
    if (slice.length === 0) {
      body = el('div', { class: 'empty' }, [
        el('h2', { text: 'No protocol matches that filter' }),
        el('p', { text: 'Loosen the search, the category or the TVL floor.' }),
        el('button', { class: 'button primary', type: 'button', text: 'Clear filters', onclick: function () { state.q = ''; state.cat = 'all'; state.chain = 'all'; state.watch = false; state.minTvl = 0; state.verdict = 'all'; state.page = 0; writeHash(); render(); } })
      ]);
    } else {
      var rows = slice.map(function (r) {
        return el('tr', {
          'data-selected': state.detail === r.slug ? 'true' : null,
          tabindex: '0',
          onclick: function () { openDetail(r.slug); },
          onkeydown: function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openDetail(r.slug); } }
        }, [
          el('td', { class: 'rank', text: '#' + r.rank }),
          el('td', { class: 'name' }, [el('b', { text: r.name }), r.watchlist ? el('span', { class: 'badge', text: 'WATCHLIST' }) : null]),
          el('td', { class: 'cat', text: r.category || 'Other' }),
          el('td', { class: 'chains', text: r.chains.slice(0, 2).join(', ') + (r.chains.length > 2 ? ' +' + (r.chains.length - 2) : '') }),
          el('td', { class: 'num', text: fmtUsd(r.tvl_usd) }),
          el('td', { class: 'num ' + ((r.change_7d || 0) >= 0 ? 'up' : 'down'), text: fmtPct(r.change_7d) }),
          el('td', { class: 'num', text: fmtMult(r.peer_multiple) }),
          el('td', { class: 'num conf', text: fmtConf(r.confidence) }),
          el('td', { class: 'num', text: fmtUsd(r.implied_value_usd) }),
          el('td', { class: 'num', text: r.odds === undefined ? '—' : fmtRate(r.odds) }),
          verdictCell(r),
          flagsCell(r)
        ]);
      });
      body = el('div', { class: 'tablewrap' }, el('table', null, [
        el('thead', null, el('tr', null, [
          sortHeader('rank', 'Rank'),
          sortHeader('name', 'Protocol'),
          sortHeader('cat', 'Category'),
          el('th', { text: 'Chains' }),
          sortHeader('tvl', 'TVL', 'num'),
          sortHeader('change', '7d', 'num'),
          sortHeader('peer', 'Peer ×', 'num'),
          sortHeader('conf', 'Conf.', 'num'),
          sortHeader('implied', 'Implied', 'num'),
          sortHeader('odds', 'Odds', 'num'),
          el('th', { text: 'Verdict' }),
          el('th', { text: 'Flags' })
        ])),
        el('tbody', null, rows)
      ]));
    }
    var pager = el('div', { class: 'pager' }, [
      el('span', { text: list.length === 0 ? '0 rows' : 'Showing ' + (state.page * PAGE_SIZE + 1) + '–' + Math.min(list.length, (state.page + 1) * PAGE_SIZE) + ' of ' + list.length }),
      el('button', { class: 'button', type: 'button', text: '← Prev', disabled: state.page === 0 ? 'disabled' : null, onclick: function () { state.page--; writeHash(); render(); } }),
      el('span', { text: 'Page ' + (state.page + 1) + ' / ' + pages }),
      el('button', { class: 'button', type: 'button', text: 'Next →', disabled: state.page >= pages - 1 ? 'disabled' : null, onclick: function () { state.page++; writeHash(); render(); } })
    ]);
    return el('section', { class: 'panel', id: 'board', 'aria-label': 'Ranked board' }, [
      el('h2', { text: 'The board — pre-token protocols by implied value' }),
      el('p', { class: 'sub', text: 'Click a row for its model breakdown and farm plan. Rank 1 is the board\'s most valuable protocol.' }),
      body, pager
    ]);
  }

  function liveTable() {
    var rows = DATA.live.map(function (r) {
      return el('tr', null, [
        el('td', { class: 'name' }, [el('b', { text: r.name }), el('span', { class: 'slug', text: r.slug })]),
        el('td', { text: r.category || 'Other' }),
        el('td', { text: r.chains.slice(0, 3).join(', ') }),
        el('td', { class: 'num', text: fmtUsd(r.tvl_usd) }),
        el('td', { class: 'num', text: fmtUsd(r.mcap_usd) }),
        el('td', { class: 'num', text: r.multiple === null ? '—' : fmtMult(r.multiple) })
      ]);
    });
    return el('section', { class: 'panel', id: 'board', 'aria-label': 'Live-token comparables' }, [
      el('h2', { text: 'Live-token comparables — where the multiples come from' }),
      el('p', { class: 'sub', text: 'These protocols already trade, so the board shows the market\'s own value for them. Their market-cap-to-TVL multiples are the peer multiples the pre-token board is priced from, by category.' }),
      el('div', { class: 'tablewrap' }, el('table', null, [
        el('thead', null, el('tr', null, [
          el('th', { text: 'Protocol' }), el('th', { text: 'Category' }), el('th', { text: 'Chains' }),
          el('th', { class: 'num', text: 'TVL' }), el('th', { class: 'num', text: 'Market cap' }), el('th', { class: 'num', text: 'Multiple' })
        ])),
        el('tbody', null, rows)
      ]))
    ]);
  }

  function openDetail(slug) {
    state.detail = slug;
    writeHash();
    render();
    var d = document.getElementById('detail');
    if (d) d.scrollIntoView({ block: 'start' });
  }

  function detailPanel() {
    if (!state.detail) return null;
    var r = findRow(state.detail);
    if (!r) return null;
    var steps = r.farm_steps || [];
    // Named peers come from the row itself: they are drawn from the FULL live set, not
    // from the dashboard's displayed top-24 comparables, so a category's only peer
    // is named here even when it is not in that top 24.
    var peerNote = (r.peer_examples && r.peer_examples.length > 0)
      ? r.peer_examples.join(', ')
      : 'No live-token peer in this category — the board used the global multiple ' + fmtMult(DATA.global_multiple) + '.';
    var stepItems = steps.map(function (s) {
      var html = esc(s).replace(/Cost:/g, '<b>Cost:</b>').replace(/Time:/g, '<b>Time:</b>');
      return el('li', { html: html });
    });
    var cost = r.farm_cost || null;
    var costRows = [
      el('dt', { text: 'Odds (base rate)' }), el('dd', { text: r.odds === undefined ? '—' : fmtRate(r.odds) + ' (' + (r.odds_band || '') + ')' }),
      el('dt', { text: 'Expected value' }), el('dd', { text: r.ev_usd === undefined ? '—' : fmtUsd(r.ev_usd) }),
      el('dt', { text: 'Farm verdict' }), el('dd', { text: r.verdict === undefined ? '—' : r.verdict + (r.break_even_share === undefined ? '' : ' · break-even ' + fmtShare(r.break_even_share)) }),
      el('dt', { text: 'Total farm cost' }), el('dd', { text: cost === null ? '—' : fmtUsd2(cost.total_cost_usd) + ' = $' + cost.capital_usd + ' capital + ' + (cost.gas_total_usd === null ? 'N/A gas' : fmtUsd2(cost.gas_total_usd) + ' gas') }),
      el('dt', { text: 'Gas' }), el('dd', { text: cost === null ? '—' : (cost.gas_per_tx_usd === null ? 'N/A on ' + cost.gas_chain + ' (not in the gas table)' : fmtUsd2(cost.gas_per_tx_usd) + ' / tx on ' + cost.gas_chain + ' × ' + cost.tx_total + ' tx') }),
      el('dt', { text: 'Farm time' }), el('dd', { text: cost === null ? '—' : cost.total_minutes + ' min (' + cost.total_hours.toFixed(2) + ' h)' }),
      el('dt', { text: 'Integrity' }), el('dd', { class: 'note', text: r.integrity === undefined ? '—' : (r.integrity.length === 0 ? 'clean — no flags' : r.integrity.join(', ')) })
    ];
    return el('section', { class: 'panel detail', id: 'detail', 'aria-label': 'Protocol detail' }, [
      el('h2', null, ['#' + r.rank + ' — ' + r.name, r.watchlist ? el('span', { class: 'badge', text: 'WATCHLIST' }) : null]),
      el('p', { class: 'sub', text: (r.category || 'Other') + ' · ' + r.chains.join(', ') + ' · listed ' + (r.listed_at || 'date unknown') + ' · records no token' }),
      el('div', { class: 'detail-grid' }, [
        el('div', null, [
          el('h3', { text: 'Implied value — how the model prices it' }),
          el('dl', { class: 'kv' }, [
            el('dt', { text: 'TVL' }), el('dd', { text: fmtUsd(r.tvl_usd) }),
            el('dt', { text: 'Guarded multiple' }), el('dd', { text: fmtMult(r.guarded_multiple) + ' (' + r.peer_count + (r.peer_count === 1 ? ' peer, ' : ' peers, ') + r.peer_source + ')' }),
            el('dt', { text: 'Size curve' }), el('dd', { text: r.curve_multiple === null ? 'not kept (failed held-out)' : fmtMult(r.curve_multiple) + ' at this TVL' }),
            el('dt', { text: 'Hybrid multiple' }), el('dd', { text: fmtMult(r.peer_multiple) + ' = ' + r.hybrid_weight.toFixed(1) + ' × guarded + ' + (1 - r.hybrid_weight).toFixed(1) + ' × curve' }),
            el('dt', { text: 'Multiple source' }), el('dd', { class: 'note', text: r.peer_note }),
            el('dt', { text: 'Confidence' }), el('dd', { text: r.confidence.toFixed(3) + ' (display only — never a rank)' }),
            el('dt', { text: '7-day change' }), el('dd', { text: fmtPct(r.change_7d) + ' → growth ' + r.growth_multiplier.toFixed(3) + '×' }),
            el('dt', { text: 'Age' }), el('dd', { text: fmtAge(r.age_days) + ' → maturity ' + r.maturity_multiplier.toFixed(3) + '×' }),
            el('dt', { text: 'Chains' }), el('dd', { text: r.chains.length + ' → ' + r.chain_multiplier.toFixed(3) + '×' }),
            el('dt', { text: 'Implied value' }), el('dd', { text: fmtUsd(r.implied_value_usd) }),
            el('dt', { text: 'Live peers' }), el('dd', { class: 'note', text: peerNote })
          ]),
          el('h3', { text: 'The formula' }),
          el('pre', { class: 'formula', text: 'hybrid multiple = 0.8 × guarded multiple + 0.2 × curve multiple\n  guarded = (n × category median + 3 × global) / (n + 3)\n  guarded: a category median outside 0.05–2.00× carries no\n  signal, and the row keeps the global multiple instead\n  curve = C × TVL^(a-1), fitted on live-token peers, kept only\n  when it beats the flat median on both held-out tests\nimplied = TVL × hybrid multiple\n  × (1 + 0.6 × clamp(7d change, −50%, +100%) / 100)\n  × (0.7 + 0.3 × min(age, 1095d) / 1095)\n  × (1 + 0.03 × min(chains − 1, 4))\nconfidence = 0.5 × n/(n+3) + 0.3 × data known + 0.2 × min(TVL/$50M, 1)\n  display only: it never changes a rank or an implied value\nodds = share of protocols in the row\'s age/TVL band that already\n  have a token (descriptive, never a forecast); EV = implied × odds\nverdict: FARM when cost/EV < 0.03%, THIN < 0.06%, else SKIP' })
        ]),
        el('div', null, [
          el('h3', { text: 'Farm plan — six steps, with cost and time' }),
          el('ol', { class: 'steps' }, stepItems),
          el('h3', { text: 'Cost, odds and verdict' }),
          el('dl', { class: 'kv' }, costRows),
          el('p', { class: 'note', text: 'The plan is the radar\'s own: it never predicts whether or when a token is issued, and a protocol that records no token may still have one its DefiLlama record does not carry. Costs and times are stated assumptions (capital tiers by TVL, gas per transaction by chain, 5–15 minutes per action), not snapshot data — the snapshot carries no gas price per chain and no points-page information. Gas on a chain the table does not name shows N/A, never $0.00.' })
        ])
      ])
    ]);
  }

  function modelPanel() {
    var lab = DATA.model_lab;
    var rows = DATA.peers.map(function (p) {
      return el('tr', null, [
        el('td', { text: p.category }),
        el('td', { class: 'num', text: String(p.peers) }),
        el('td', { class: 'num', text: p.raw_median === null ? '—' : fmtMult(p.raw_median) }),
        el('td', { class: 'num', text: fmtMult(p.used_multiple) }),
        el('td', { text: p.source === 'category' ? 'Category median, shrunk toward global (k=3)' : 'Global multiple (guard or no peers)' })
      ]);
    });
    var bandRows = (DATA.odds_bands || []).map(function (b) {
      return el('tr', null, [
        el('td', { text: 'Age ' + (b.age_band + 1) + ' × TVL ' + (b.tvl_band + 1) }),
        el('td', { class: 'num', text: String(b.n) }),
        el('td', { class: 'num', text: String(b.live) }),
        el('td', { class: 'num', text: fmtRate(b.rate) })
      ]);
    });
    var gasRows = Object.keys(DATA.gas || {}).sort().map(function (chain) {
      return el('tr', null, [
        el('td', { text: chain }),
        el('td', { class: 'num', text: fmtUsd2(DATA.gas[chain]) })
      ]);
    });
    return el('section', { class: 'panel', 'aria-label': 'How the model works' }, [
      el('h2', { text: 'How the model works' }),
      el('p', { class: 'sub', text: 'Every multiple below is the median market-cap-to-TVL ratio of the live-token protocols in that category, read from this same snapshot. A category median is shrunk toward the global multiple of ' + fmtMult(DATA.global_multiple) + ' with k=3: (n × median + 3 × global) / (n + 3). A raw median outside 0.05×–2.00× is treated as an artefact of one or two extreme peers, not a price — those categories keep the global multiple. Multiples are clamped to 0.05×–2.00×. Unknown ages take the pre-token median age of ' + DATA.median_age_days + ' days.' }),
      el('p', { class: 'sub', text: 'The hybrid blends that guarded multiple (weight ' + lab.hybridWeight.toFixed(1) + ') with a size curve fitted on ' + lab.nPeersFit + ' live-token peers with full data (log mcap = log C + a × log TVL, a = ' + (lab.exponentA === null ? '—' : lab.exponentA.toFixed(4)) + '). The curve is kept only because it beat the flat median on both held-out tests: walk-forward log-MAE ' + lab.maeWalkForwardFit + ' vs flat ' + lab.maeWalkForwardFlat + ' (lift ' + lab.liftWalkForward + '×), leave-one-out ' + lab.maeLooFit + ' vs flat ' + lab.maeLooFlat + ' (lift ' + lab.liftLoo + '×). If either test had failed, every row would use the guarded multiple alone. The blend keeps the top of the board near the flat anchor instead of compressing it 3.7× the way the pure curve did.' }),
      el('p', { class: 'sub', text: 'Confidence (0–1) = 0.5 × peers/(peers+3) + 0.3 × data known + 0.2 × min(TVL/$50M, 1). The weights are a design choice, stated here, not derived from the data — and confidence never changes a rank. Odds are the share of protocols in an age/TVL band that already have a token: descriptive, never a forecast for the protocol. Farm costs and times are stated assumptions, not snapshot data: the snapshot has no gas price per chain and no points-page information, so no step claims either.' }),
      el('div', { class: 'tablewrap peers' }, el('table', null, [
        el('thead', null, el('tr', null, [
          el('th', { text: 'Category' }), el('th', { class: 'num', text: 'Live peers' }),
          el('th', { class: 'num', text: 'Raw median' }), el('th', { class: 'num', text: 'Multiple used' }), el('th', { text: 'Source' })
        ])),
        el('tbody', null, rows)
      ])),
      el('h2', { text: 'Odds bands — share of protocols in each band that already have a token' }),
      el('p', { class: 'sub', text: 'Descriptive only: a band\'s rate is the share of protocols in it that already trade a token. It never forecasts whether this protocol will, and it never changes a rank.' }),
      el('div', { class: 'tablewrap peers' }, el('table', null, [
        el('thead', null, el('tr', null, [
          el('th', { text: 'Band' }), el('th', { class: 'num', text: 'Protocols' }),
          el('th', { class: 'num', text: 'Already live' }), el('th', { class: 'num', text: 'Base rate' })
        ])),
        el('tbody', null, bandRows)
      ])),
      el('h2', { text: 'Gas per transaction by chain — stated assumptions' }),
      el('p', { class: 'sub', text: 'The snapshot carries no gas price, so these are stated assumptions by chain family, not data. A chain not named here shows gas N/A on its farm plan, never $0.00.' }),
      el('div', { class: 'tablewrap peers' }, el('table', null, [
        el('thead', null, el('tr', null, [
          el('th', { text: 'Chain' }), el('th', { class: 'num', text: 'Gas / tx' })
        ])),
        el('tbody', null, gasRows)
      ]))
    ]);
  }

  function footer() {
    var ac = DATA.accounting;
    return el('footer', { class: 'foot' }, [
      el('p', null, [
        el('b', { text: 'What the radar does not say. ' }),
        'A protocol on this board records no token in the snapshot; that is DefiLlama\'s record, not proof it has none. The implied value is the radar\'s own claim, never make.fun\'s, and it says nothing about whether or when a token is issued. Farm at your own risk, with money you can afford to lose, and claim only from a protocol\'s own page.'
      ]),
      el('p', { text: 'Snapshot ' + DATA.as_of + ' · ' + DATA.rows.length + ' pre-token protocols ranked · ' + DATA.live.length + ' live-token protocols set aside · Model ' + DATA.model_version + ' · Accounting: ranked ' + ac.ranked + ' + live-token ' + ac.liveToken + ' + pre-token not ranked ' + ac.unrankedPreToken + ' + token recorded, no market cap ' + ac.tokenNoMcap + ' = ' + ac.total })
    ]);
  }

  function render() {
    var app = document.getElementById('app');
    if (!app || !DATA) return;
    app.innerHTML = '';
    var wrap = el('div', { class: 'wrap' }, [
      header(), integrityStrip(), controls(),
      state.tab === 'pre' ? boardTable() : liveTable(),
      detailPanel(), modelPanel(), footer()
    ]);
    app.appendChild(wrap);
    app.setAttribute('aria-busy', 'false');
    document.documentElement.setAttribute('data-rendered', 'true');
    window.__ready = true;
  }

  readHash();
  if (typeof document !== 'undefined' && DATA) {
    render();
    // A deep link to a protocol (…#detail=<slug>) lands on its detail panel, not on the
    // top of the board: the panel is rendered below the table, so scroll to it once on load.
    var firstDetail = document.getElementById('detail');
    if (firstDetail) firstDetail.scrollIntoView({ block: 'start' });
    window.addEventListener('hashchange', function () { readHash(); render(); });
  }
})();
