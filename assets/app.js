(function () {
  'use strict';

  function note(s) { document.getElementById('sourceNote').textContent = s; }
  if (location.protocol === 'file:' || !window.fetch) {
    note('请通过本地服务打开：python scripts/serve.py → http://127.0.0.1:8000/');
    return;
  }
  function getJSON(p) {
    return fetch(p).then(function (r) {
      if (!r.ok) { throw new Error(p + ' HTTP ' + r.status); }
      return r.json();
    });
  }

  /* ---- parse the | delimited text into per-index column series ---- */
  function parseDataset(text, M) {
    var ds = M.dataset, sep = ds.delimiter;
    var lines = text.replace(/\r/g, '').split('\n');
    var pos = {};
    lines[0].split(sep).forEach(function (h, i) { pos[h] = i; });
    if (pos[ds.code_col] === undefined || pos[ds.date_col] === undefined) {
      throw new Error('表头缺少 ' + ds.code_col + ' / ' + ds.date_col);
    }
    var keys = ds.keys, cols = ds.columns, series = {};
    M.indices.indices.forEach(function (it) {
      var s = { code: it.code, dates: [] };
      keys.forEach(function (k) { s[k] = []; });
      series[it.code] = s;
    });
    for (var i = 1; i < lines.length; i++) {
      var l = lines[i];
      if (!l) { continue; }
      var p = l.split(sep), s = series[p[pos[ds.code_col]]];
      if (!s) { continue; }
      var d = p[pos[ds.date_col]];
      s.dates.push(d.slice(0, 4) + '-' + d.slice(4, 6) + '-' + d.slice(6, 8));
      for (var j = 0; j < cols.length; j++) {
        var v = p[pos[cols[j]]];
        s[keys[j]].push(v === undefined || v === '' ? null : Number(v));
      }
    }
    Object.keys(series).forEach(function (c) {
      var s = series[c];
      s.count = s.dates.length;
      s.start = s.count ? s.dates[0].replace(/-/g, '') : null;
      s.end = s.count ? s.dates[s.count - 1].replace(/-/g, '') : null;
    });
    return { meta: M.meta, indices: M.indices, events: M.events,
             snapshot: M.snapshot, series: series };
  }

  /* ---- load the daily txt files ----
     1) scripts/serve.py exposes /api/index-valuations: one aggregate request.
     2) plain static hosting: read data/dates.txt, then fetch each daily txt
        concurrently and merge (no duplicated data files, no build step). */
  function loadDataset(M, cb) {
    var ds = M.dataset, header = ds.header;
    function fail(msg) { note('数据未加载：' + msg); }
    function start(text) {
      var t = text ? text.replace(/^\r/, '') : '';
      if (t.indexOf(header) !== 0) { fail('表头不匹配，请检查 config/dataset.json'); return; }
      try { cb(parseDataset(t, M)); } catch (e) { fail('解析失败 ' + e.message); }
    }
    function fetchDaily(dirs, done) {
      var texts = new Array(dirs.length), next = 0, active = 0, failed = 0, CONC = 24;
      function pump() {
        while (active < CONC && next < dirs.length) {
          (function (k) {
            active++;
            fetch('data/' + dirs[k] + '/' + ds.daily_file).then(function (r) {
              if (!r.ok) { throw new Error('HTTP ' + r.status); }
              return r.text();
            }).then(function (t) { texts[k] = t; }).catch(function () { texts[k] = ''; failed++; })
              .then(function () {
                active--;
                if (next % 1000 === 0) { note('加载每日数据 ' + next + '/' + dirs.length + ' …'); }
                if (next >= dirs.length && active === 0) { done(texts, failed); } else { pump(); }
              });
          })(next++);
        }
      }
      pump();
    }
    function viaIndex() {
      fetch('data/' + ds.dates_index).then(function (r) {
        if (!r.ok) { throw new Error('HTTP ' + r.status); }
        return r.text();
      }).then(function (t) {
        var dirs = t.replace(/\r/g, '').split('\n').filter(Boolean);
        if (!dirs.length) { fail('data/' + ds.dates_index + ' 为空'); return; }
        fetchDaily(dirs, function (texts, failed) {
          var out = [header];
          texts.forEach(function (tx) {
            tx.replace(/\r/g, '').split('\n').forEach(function (l, i) { if (i && l) { out.push(l); } });
          });
          note('已读取 ' + dirs.length + ' 个每日文件' + (failed ? '（' + failed + ' 个失败）' : ''));
          start(out.join('\n'));
        });
      }).catch(function (e) { fail('无法读取 data/' + ds.dates_index + '：' + e.message); });
    }
    fetch(ds.aggregate_api).then(function (r) {
      if (!r.ok) { throw new Error('HTTP ' + r.status); }
      return r.text();
    }).then(function (t) {
      if (t.replace(/^\r/, '').indexOf(header) === 0) { start(t); } else { viaIndex(); }
    }).catch(viaIndex);
  }

  Promise.all([getJSON('config/dataset.json'), getJSON('config/indices.json'),
               getJSON('config/market_events.json'), getJSON('data/meta.json')])
    .then(function (a) {
      var M = { dataset: a[0], indices: a[1], events: a[2],
                meta: a[3].meta || {}, snapshot: a[3].snapshot || {} };
      loadDataset(M, boot);
    }).catch(function (e) { note('配置加载失败：' + e.message); });

  function boot(D) {
  var CFG = D.indices, EV = D.events, SNAP = D.snapshot, S = D.series, META = D.meta;
  var C = CFG.colors;
  var PAGE_SIZE = 20;
  var state = { code: CFG.indices[0].code, span: 'ALL', events: true, level: 'all', page: 0 };
  var cur = { dates: [], rows: [], rowByDate: {} };
  var charts = {};

  function $(id) { return document.getElementById(id); }
  function fmtDate(s) { return s.slice(0, 4) + '-' + s.slice(4, 6) + '-' + s.slice(6, 8); }
  function fmtNum(v, d) {
    if (d === undefined) { d = 2; }
    return (v === null || v === undefined || !isFinite(v)) ? '—' : Number(v).toFixed(d);
  }
  function esc(s) { return String(s).replace(/[&<>"']/g, function (m) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m];
  }); }
  function quantile(vals, q) {
    var a = vals.filter(function (v) { return typeof v === 'number' && isFinite(v); }).sort(function (x, y) { return x - y; });
    if (!a.length) { return null; }
    var pos = (a.length - 1) * q, lo = Math.floor(pos), hi = Math.ceil(pos);
    return a[lo] + (a[hi] - a[lo]) * (pos - lo);
  }
  function pctColor(v) {
    if (v === null || v === undefined) { return C.pe; }
    if (v >= 80) { return C.high; }
    if (v <= 20) { return C.low; }
    return C.pe;
  }
  function nameOf(code) {
    for (var i = 0; i < CFG.indices.length; i++) {
      if (CFG.indices[i].code === code) { return CFG.indices[i].short; }
    }
    return code;
  }
  function spanDays(key) {
    for (var i = 0; i < CFG.spans.length; i++) {
      if (CFG.spans[i].key === key) { return CFG.spans[i].days; }
    }
    return 0;
  }

  var AX = {
    axisLine: { lineStyle: { color: '#2a3b58' } },
    axisTick: { show: false },
    axisLabel: { color: '#7b8fae', fontSize: 11 },
    splitLine: { lineStyle: { color: '#18243a' } },
    nameTextStyle: { color: '#7b8fae', fontSize: 11 }
  };
  function axis(extra) {
    var o = JSON.parse(JSON.stringify(AX));
    if (extra) { for (var k in extra) { o[k] = extra[k]; } }
    return o;
  }
  var TOOLTIP = {
    trigger: 'axis',
    backgroundColor: '#16223a',
    borderColor: '#2a3b58',
    borderWidth: 1,
    textStyle: { color: '#e6edf7', fontSize: 12 },
    axisPointer: { type: 'line', lineStyle: { color: '#3a4d6d' } },
    extraCssText: 'box-shadow:none;border-radius:8px;'
  };
  var LEGEND = { top: 0, right: 8, textStyle: { color: '#a9bad3', fontSize: 11 }, itemWidth: 14, itemHeight: 3 };

  function buildWindow() {
    var s = S[state.code];
    var days = spanDays(state.span);
    var n = s.dates.length;
    var start = days > 0 ? Math.max(0, n - days) : 0;
    var dates = [], rows = [], map = {};
    for (var i = start; i < n; i++) {
      var r = {
        date: fmtDate(s.dates[i]), pe: s.pe[i], pb: s.pb[i],
        pe_pct: s.pe_pct[i], pb_pct: s.pb_pct[i],
        dy: s.dy[i], rp: s.rp[i], pe_ex: s.pe_ex[i]
      };
      dates.push(r.date);
      rows.push(r);
      map[r.date] = r;
    }
    cur.dates = dates;
    cur.rows = rows;
    cur.rowByDate = map;
  }

  function chart(id) {
    if (!charts[id]) { charts[id] = echarts.init($(id), null, { renderer: 'canvas' }); }
    return charts[id];
  }

  function renderTabs() {
    var h = '';
    CFG.indices.forEach(function (it) {
      h += '<button class="tab' + (it.code === state.code ? ' active' : '') + '" data-code="' + it.code + '">' +
        esc(it.short) + '<span class="tab-tag">' + esc(it.tag) + '</span></button>';
    });
    $('indexTabs').innerHTML = h;
    Array.prototype.forEach.call($('indexTabs').querySelectorAll('.tab'), function (b) {
      b.addEventListener('click', function () {
        state.code = b.getAttribute('data-code');
        state.page = 0;
        renderTabs();
        updateAll();
      });
    });
  }

  function renderSpans() {
    var h = '';
    CFG.spans.forEach(function (sp) {
      h += '<button data-span="' + sp.key + '"' + (sp.key === state.span ? ' class="active"' : '') + '>' + sp.label + '</button>';
    });
    $('spanSeg').innerHTML = h;
    Array.prototype.forEach.call($('spanSeg').querySelectorAll('button'), function (b) {
      b.addEventListener('click', function () {
        state.span = b.getAttribute('data-span');
        state.page = 0;
        renderSpans();
        updateAll();
      });
    });
  }

  function renderEventLevelSeg() {
    var opts = [['all', '全部'], ['major', '主要'], ['secondary', '次要']];
    $('eventLevelSeg').innerHTML = opts.map(function (o) {
      return '<button data-level="' + o[0] + '"' + (o[0] === state.level ? ' class="active"' : '') + '>' + o[1] + '</button>';
    }).join('');
    Array.prototype.forEach.call($('eventLevelSeg').querySelectorAll('button'), function (b) {
      b.addEventListener('click', function () {
        state.level = b.getAttribute('data-level');
        renderEventLevelSeg();
        renderEvents();
      });
    });
  }

  function renderKPI() {
    var s = S[state.code], snap = SNAP[state.code] || {};
    var last = cur.rows[cur.rows.length - 1] || {};
    var lv = snap.valuation_level_10y || {};
    var cards = [
      { label: 'PE (TTM)', color: C.pe, value: fmtNum(last.pe), unit: '倍',
        foot: '实时快照 ' + fmtNum(snap.realtime_pe_ttm) + ' 倍 · ' + (snap.realtime_date || '—'), bar: null },
      { label: 'PB (LF)', color: C.pb, value: fmtNum(last.pb), unit: '倍',
        foot: '近10年 PB 分位 ' + fmtNum(lv.pb_lf_percentile, 1) + '%', bar: null },
      { label: 'PE 近5年分位', color: C.pePct, value: fmtNum(last.pe_pct, 1), unit: '%',
        foot: '近10年 PE 分位 ' + fmtNum(lv.pe_ttm_percentile, 1) + '%（剔除负值口径）', bar: last.pe_pct },
      { label: 'PB 近5年分位', color: C.pbPct, value: fmtNum(last.pb_pct, 1), unit: '%',
        foot: '近10年区间 ' + fmtNum(lv.pb_lf_min) + '–' + fmtNum(lv.pb_lf_max) + ' 倍', bar: last.pb_pct }
    ];
    $('kpiGrid').innerHTML = cards.map(function (c) {
      var bar = c.bar === null || c.bar === undefined ? '' :
        '<div class="pct-bar"><i style="width:' + Math.max(0, Math.min(100, c.bar)) + '%;background:' + pctColor(c.bar) + '"></i></div>';
      return '<div class="kpi" style="--kpi-color:' + c.color + '">' +
        '<div class="kpi-label">' + c.label + '</div>' +
        '<div class="kpi-value">' + c.value + '<span class="unit">' + c.unit + '</span></div>' +
        '<div class="kpi-foot">' + esc(c.foot) + '</div>' + bar + '</div>';
    }).join('');
  }

  function eventLines() {
    if (!state.events) { return []; }
    var valid = {};
    cur.dates.forEach(function (d) { valid[d] = 1; });
    return EV.events.filter(function (e) { return valid[e.date]; }).map(function (e) {
      return {
        xAxis: e.date,
        name: e.label,
        lineStyle: { color: e.type === 'high' ? 'rgba(240,101,95,.42)' : 'rgba(63,191,127,.42)', type: 'dashed', width: 1 },
        label: { show: false }
      };
    });
  }

  function renderMain() {
    var pe = cur.rows.map(function (r) { return r.pe; });
    var pb = cur.rows.map(function (r) { return r.pb; });
    var levelLines = [];
    [0.2, 0.5, 0.8].forEach(function (q) {
      var v = quantile(pe, q);
      if (v === null) { return; }
      levelLines.push({
        yAxis: Number(v.toFixed(3)),
        name: 'PE ' + Math.round(q * 100) + '%分位 ' + v.toFixed(2),
        lineStyle: { color: '#3a4d6d', type: 'dashed', width: 1 },
        label: { show: true, formatter: '{b}', color: '#7b8fae', fontSize: 10, position: 'insideEndTop' }
      });
    });

    var opt = {
      backgroundColor: 'transparent',
      animation: false,
      grid: { left: 58, right: 58, top: 26, bottom: 58 },
      legend: Object.assign({}, LEGEND, { data: ['PE (TTM)', 'PB (LF)'] }),
      tooltip: Object.assign({}, TOOLTIP, {
        formatter: function (ps) {
          if (!ps || !ps.length) { return ''; }
          var r = cur.rowByDate[ps[0].axisValue];
          if (!r) { return ''; }
          return '<b>' + r.date + '</b><br/>PE (TTM)：' + fmtNum(r.pe) + ' 倍<br/>PB (LF)：' + fmtNum(r.pb) +
            ' 倍<br/>PE 近5年分位：' + fmtNum(r.pe_pct, 1) + '%<br/>PB 近5年分位：' + fmtNum(r.pb_pct, 1) + '%';
        }
      }),
      xAxis: axis({ type: 'category', data: cur.dates, boundaryGap: false,
        axisLabel: { color: '#7b8fae', fontSize: 11, formatter: function (v) { return v.slice(0, 7); } },
        splitLine: { show: false } }),
      yAxis: [
        axis({ type: 'value', name: 'PE (倍)', scale: true }),
        axis({ type: 'value', name: 'PB (倍)', scale: true, splitLine: { show: false } })
      ],
      dataZoom: [
        { type: 'inside', xAxisIndex: 0, filterMode: 'none' },
        { type: 'slider', xAxisIndex: 0, height: 16, bottom: 16, borderColor: '#1e2c44',
          backgroundColor: '#0c1422', fillerColor: 'rgba(78,168,255,.12)',
          handleStyle: { color: '#4ea8ff', borderColor: '#4ea8ff' },
          textStyle: { color: '#7b8fae', fontSize: 10 }, filterMode: 'none' }
      ],
      series: [
        { name: 'PE (TTM)', type: 'line', yAxisIndex: 0, data: pe, showSymbol: false,
          lineStyle: { width: 1.6, color: C.pe }, itemStyle: { color: C.pe },
          markLine: { symbol: 'none', silent: true, data: levelLines } },
        { name: 'PB (LF)', type: 'line', yAxisIndex: 1, data: pb, showSymbol: false,
          lineStyle: { width: 1.6, color: C.pb }, itemStyle: { color: C.pb },
          markLine: { symbol: 'none', silent: true, data: eventLines() } }
      ]
    };
    chart('mainChart').setOption(opt, true);
  }

  function renderPct() {
    var opt = {
      backgroundColor: 'transparent', animation: false,
      grid: { left: 46, right: 20, top: 26, bottom: 34 },
      legend: Object.assign({}, LEGEND, { data: ['PE 近5年分位', 'PB 近5年分位'] }),
      tooltip: Object.assign({}, TOOLTIP, { formatter: function (ps) {
        if (!ps || !ps.length) { return ''; }
        var out = '<b>' + ps[0].axisValue + '</b>';
        ps.forEach(function (p) { out += '<br/>' + p.marker + p.seriesName + '：' + fmtNum(p.value, 1) + '%'; });
        return out;
      } }),
      xAxis: axis({ type: 'category', data: cur.dates, boundaryGap: false,
        axisLabel: { color: '#7b8fae', fontSize: 11, formatter: function (v) { return v.slice(0, 7); } },
        splitLine: { show: false } }),
      yAxis: axis({ type: 'value', min: 0, max: 100, interval: 25,
        axisLabel: { color: '#7b8fae', fontSize: 11, formatter: '{value}%' } }),
      dataZoom: [{ type: 'inside', xAxisIndex: 0, filterMode: 'none' }],
      series: [
        { name: 'PE 近5年分位', type: 'line', data: cur.rows.map(function (r) { return r.pe_pct; }),
          showSymbol: false, lineStyle: { width: 1.5, color: C.pePct }, itemStyle: { color: C.pePct },
          areaStyle: { color: 'rgba(255,180,92,.08)' },
          markLine: { symbol: 'none', silent: true, data: [
            { yAxis: 80, name: '80% 偏热', lineStyle: { color: 'rgba(240,101,95,.55)', type: 'dashed' },
              label: { formatter: '{b}', color: '#f0655f', fontSize: 10, position: 'insideEndTop' } },
            { yAxis: 20, name: '20% 偏冷', lineStyle: { color: 'rgba(63,191,127,.55)', type: 'dashed' },
              label: { formatter: '{b}', color: '#3fbf7f', fontSize: 10, position: 'insideEndBottom' } }
          ] } },
        { name: 'PB 近5年分位', type: 'line', data: cur.rows.map(function (r) { return r.pb_pct; }),
          showSymbol: false, lineStyle: { width: 1.5, color: C.pbPct }, itemStyle: { color: C.pbPct } }
      ]
    };
    chart('pctChart').setOption(opt, true);
  }

  function renderCmp() {
    var items = CFG.indices.map(function (it) {
      var s = S[it.code];
      var n = s.dates.length;
      return { short: it.short, pe: s.pe_pct[n - 1], pb: s.pb_pct[n - 1] };
    });
    var opt = {
      backgroundColor: 'transparent', animation: false,
      grid: { left: 82, right: 28, top: 26, bottom: 26 },
      legend: Object.assign({}, LEGEND, { data: ['PE 分位', 'PB 分位'] }),
      tooltip: Object.assign({}, TOOLTIP, { trigger: 'item', formatter: function (p) {
        return p.name + '<br/>' + p.marker + p.seriesName + '：' + fmtNum(p.value, 1) + '%';
      } }),
      xAxis: axis({ type: 'value', min: 0, max: 100, axisLabel: { color: '#7b8fae', fontSize: 11, formatter: '{value}%' } }),
      yAxis: axis({ type: 'category', data: items.map(function (i) { return i.short; }).reverse(),
        splitLine: { show: false } }),
      series: [
        { name: 'PE 分位', type: 'bar', barGap: '20%', barWidth: 9,
          data: items.map(function (i) { return i.pe; }).reverse(),
          itemStyle: { borderRadius: [0, 3, 3, 0], color: function (p) {
            return p.value >= 80 ? C.high : (p.value <= 20 ? C.low : C.pe);
          } } },
        { name: 'PB 分位', type: 'bar', barWidth: 9,
          data: items.map(function (i) { return i.pb; }).reverse(),
          itemStyle: { borderRadius: [0, 3, 3, 0], color: function (p) {
            return p.value >= 80 ? C.high : (p.value <= 20 ? C.low : C.pb);
          } } }
      ]
    };
    chart('cmpChart').setOption(opt, true);
  }

  function renderEvents() {
    var list = EV.events.filter(function (e) {
      return state.level === 'all' || e.level === state.level;
    }).slice().reverse();
    var tbody = $('eventsTable').querySelector('tbody');
    tbody.innerHTML = list.map(function (e) {
      var cls = e.type === 'high' ? 'tag-high' : 'tag-low';
      var badge = '<span class="badge ' + (e.level === 'major' ? 'major' : '') + (e.confirmed ? '' : ' unconfirmed') + '">' +
        (e.level === 'major' ? '主要' : '次要') + (e.confirmed ? '' : ' · 未确认') + '</span>';
      return '<tr data-date="' + e.date + '">' +
        '<td class="date">' + e.date + '</td>' +
        '<td class="' + cls + '"><span class="dot" style="background:' + (e.type === 'high' ? C.high : C.low) + '"></span>' +
        (e.type === 'high' ? '高点' : '低点') + '</td>' +
        '<td class="num">' + fmtNum(e.price) + '</td>' +
        '<td>' + badge + '</td>' +
        '<td>' + esc(e.cycle) + '</td>' +
        '<td>' + esc(e.label) + '</td></tr>';
    }).join('');
    Array.prototype.forEach.call(tbody.querySelectorAll('tr'), function (tr) {
      tr.addEventListener('click', function () { locateDate(tr.getAttribute('data-date')); });
    });
    $('eventsSub').textContent = '共 ' + EV.events.length + ' 个节点，当前显示 ' + list.length + ' 个 · 点击行可在主图定位';
    $('eventsNote').textContent = EV.meta.source + ' · ' + EV.meta.price_type + ' · 核验于 ' + EV.meta.verified_at + '。' + EV.meta.note;
  }

  function locateDate(dateStr) {
    if (!cur.dates.length) { return; }
    var idx = cur.dates.indexOf(dateStr);
    if (idx < 0) {
      idx = 0;
      while (idx < cur.dates.length && cur.dates[idx] < dateStr) { idx++; }
      if (idx >= cur.dates.length) { idx = cur.dates.length - 1; }
    }
    var half = Math.min(120, Math.floor(cur.dates.length / 4));
    var a = Math.max(0, idx - half), b = Math.min(cur.dates.length - 1, idx + half);
    chart('mainChart').dispatchAction({ type: 'dataZoom', dataZoomIndex: 0,
      start: a / cur.dates.length * 100, end: b / cur.dates.length * 100 });
    chart('mainChart').dispatchAction({ type: 'dataZoom', dataZoomIndex: 1,
      start: a / cur.dates.length * 100, end: b / cur.dates.length * 100 });
  }

  function renderDetail() {
    var rows = cur.rows.slice().reverse();
    var pages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
    if (state.page >= pages) { state.page = pages - 1; }
    if (state.page < 0) { state.page = 0; }
    var part = rows.slice(state.page * PAGE_SIZE, (state.page + 1) * PAGE_SIZE);
    $('detailTable').querySelector('tbody').innerHTML = part.map(function (r) {
      return '<tr><td class="date">' + r.date + '</td>' +
        '<td class="num">' + fmtNum(r.pe) + '</td>' +
        '<td class="num">' + fmtNum(r.pb) + '</td>' +
        '<td class="num">' + fmtNum(r.pe_pct, 1) + '</td>' +
        '<td class="num">' + fmtNum(r.pb_pct, 1) + '</td>' +
        '<td class="num">' + fmtNum(r.dy) + '</td>' +
        '<td class="num">' + fmtNum(r.rp) + '</td>' +
        '<td class="num">' + fmtNum(r.pe_ex) + '</td></tr>';
    }).join('');
    $('pageInfo').textContent = (state.page + 1) + ' / ' + pages + ' 页 · 共 ' + rows.length + ' 条';
    $('prevPage').disabled = state.page === 0;
    $('nextPage').disabled = state.page >= pages - 1;
    $('detailSub').textContent = nameOf(state.code) + ' · ' + (cur.dates[0] || '—') + ' ~ ' +
      (cur.dates[cur.dates.length - 1] || '—') + ' · 按日期倒序';
  }

  function renderNotes() {
    var s = S[state.code], snap = SNAP[state.code] || {};
    $('sourceNote').textContent = '数据区间 ' + META.window_start + '–' + META.window_end +
      ' · 历史序列截至 ' + fmtDate(s.end) + ' · 抓取于 ' + META.fetched_at + ' · 来源 ' + META.source;
    $('asOfPill').textContent = '快照 ' + (snap.realtime_date || fmtDate(s.end));
    $('mainSub').textContent = nameOf(state.code) + '（' + state.code + '）· 双轴曲线 · 横向虚线为区间内 PE 的 20/50/80% 分位水平 · 竖向虚线为重要日期';
    $('mainNote').textContent = '当前窗口 ' + cur.dates.length + ' 个交易日（' + (cur.dates[0] || '—') + ' ~ ' +
      (cur.dates[cur.dates.length - 1] || '—') + '）· 来源：NeoData 估值查询，日频更新，快照 ' + (snap.realtime_date || '—');
  }

  function updateAll() {
    buildWindow();
    renderKPI();
    renderMain();
    renderPct();
    renderCmp();
    renderEvents();
    renderDetail();
    renderNotes();
  }

  $('eventsToggle').addEventListener('change', function (e) {
    state.events = e.target.checked;
    renderMain();
  });
  $('prevPage').addEventListener('click', function () { state.page--; renderDetail(); });
  $('nextPage').addEventListener('click', function () { state.page++; renderDetail(); });
  window.addEventListener('resize', function () {
    Object.keys(charts).forEach(function (k) { charts[k].resize(); });
  });

  renderTabs();
  renderSpans();
  renderEventLevelSeg();
  updateAll();
  }
})();
