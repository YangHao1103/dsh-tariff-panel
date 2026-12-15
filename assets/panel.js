/**
 * dsh-tariff-panel — DeepSeek-Flash 峰谷价目浮动面板（页面内）
 *
 * 纯 IIFE + Shadow DOM，无外部依赖。功能：
 *  - 峰/闲状态、距切换倒计时
 *  - 24 小时色带（整块分区，比 48 格更清晰）+ 时段标签 + 当前位置
 *  - 价目表、成本估算（可各自隐藏）
 *  - 自定义峰时/闲时颜色
 *  - 最小化到屏幕右缘的细条，点击还原
 *  - 拖动、位置/配置持久化（localStorage）
 *
 * 自测入口：window.__DSH_TARIFF_API__
 */
(function () {
  'use strict';

  if (window.__DSH_TARIFF_PANEL__) return;
  window.__DSH_TARIFF_PANEL__ = 1;

  var STORE_KEY = 'dsh-tariff-panel:v2';
  var OLD_KEY = 'dsh-tariff-panel:v1';

  // 官方价，USD / 1M tokens（闲时 / 峰时）
  var PRICES = {
    off: { hit: 0.003, miss: 0.15, out: 0.6 },
    peak: { hit: 0.006, miss: 0.3, out: 1.2 }
  };
  var RATE = 7.1; // 仅供人民币估算参考

  // 北京时间的峰时区段（分钟）：工作日 09:00-12:00、14:00-18:00
  var PEAK_RANGES = [[540, 720], [840, 1080]];
  var DAY = 24 * 60;

  var DEFAULT_STATE = {
    peakColor: '#c25050',
    offColor: '#2a9d6b',
    show: { countdown: true, timeline: true, prices: true, calc: true, holiday: true, notes: true },
    collapsed: false,
    railSide: 'right',
    railTop: null,
    pos: null,
    holidayKey: null,
    calc: { hit: 30, miss: 5, out: 3 }
  };

  /* ------------------------------------------------------------------ */
  /* 时间：全部按北京时间计算（UTC+8）                                    */
  /* ------------------------------------------------------------------ */

  function bjDate(ms) {
    return new Date((ms === undefined ? Date.now() : ms) + 8 * 3600 * 1000);
  }
  function pad(n) { return String(n).length < 2 ? '0' + n : String(n); }
  function dayKey(d) {
    return d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate());
  }
  /** 0=周日 … 6=周六 */
  function weekday(d) { return d.getUTCDay(); }
  function isWeekend(d) { var w = weekday(d); return w === 0 || w === 6; }
  function minuteOfDay(d) { return d.getUTCHours() * 60 + d.getUTCMinutes(); }

  function state() { return S; }

  function isHolidayNow(d) {
    return !!S.holidayKey && S.holidayKey === dayKey(d);
  }

  /** 某天的价目档：'off' 或 'peak' */
  function tariffAt(d) {
    if (isWeekend(d)) return 'off';
    if (isHolidayNow(d)) return 'off';
    var m = minuteOfDay(d);
    for (var i = 0; i < PEAK_RANGES.length; i++) {
      if (m >= PEAK_RANGES[i][0] && m < PEAK_RANGES[i][1]) return 'peak';
    }
    return 'off';
  }
  function isPeak(d) { return tariffAt(d === undefined ? bjDate() : d) === 'peak'; }

  /** 把一天切成连续区段 [{start,end,peak}]，用于色带与时段标签 */
  function segmentsFor(d) {
    d = d === undefined ? bjDate() : d;
    if (isWeekend(d) || isHolidayNow(d)) return [{ start: 0, end: DAY, peak: false }];
    var out = [];
    var cursor = 0;
    for (var i = 0; i < PEAK_RANGES.length; i++) {
      var r = PEAK_RANGES[i];
      if (r[0] > cursor) out.push({ start: cursor, end: r[0], peak: false });
      out.push({ start: r[0], end: r[1], peak: true });
      cursor = r[1];
    }
    if (cursor < DAY) out.push({ start: cursor, end: DAY, peak: false });
    return out;
  }

  /** 下一次价目切换；没有则返回 null。d 为「北京时间当作 UTC」的 Date */
  function nextSwitch(d) {
    d = d === undefined ? bjDate() : d;
    var start = d.getTime();
    var nowTariff = tariffAt(d);
    for (var t = start; t <= start + 5 * DAY * 60000; t += 60000) {
      var cand = new Date(t);
      if (tariffAt(cand) !== nowTariff) {
        return { at: t, ms: t - start, tariff: tariffAt(cand), clock: minuteOfDay(cand) };
      }
    }
    return null;
  }

  /** 剩余时长的文字，如 “3 小时 56 分” / “12 分” */
  function fmtDur(ms) {
    var totalMin = Math.max(0, Math.round(ms / 60000));
    var h = Math.floor(totalMin / 60);
    var m = totalMin % 60;
    if (h <= 0) return m + ' 分';
    if (m === 0) return h + ' 小时';
    return h + ' 小时 ' + m + ' 分';
  }
  function fmtClock(min) {
    var h = Math.floor(min / 60);
    var m = min % 60;
    return pad(h) + ':' + pad(m);
  }

  /* ------------------------------------------------------------------ */
  /* 金额                                                               */
  /* ------------------------------------------------------------------ */

  /** 金额：第三位小数非 0 时保留三位，否则保留两位（$0.003 / $0.60） */
  function money(sign, n) {
    if (!isFinite(n)) return sign + '0';
    var s = n.toFixed(3);
    if (s.slice(-1) === '0') s = n.toFixed(2);
    return sign + s;
  }
  function usd(n) { return money('$', n); }
  function cny(n) { return money('¥', n); }
  function costOf(hitWan, missWan, outWan, tariff) {
    var p = PRICES[tariff === 'peak' ? 'peak' : 'off'];
    return (hitWan * 10000 * p.hit + missWan * 10000 * p.miss + outWan * 10000 * p.out) / 1e6;
  }

  /* ------------------------------------------------------------------ */
  /* 状态                                                               */
  /* ------------------------------------------------------------------ */

  var S = load();

  function clone(o) { return JSON.parse(JSON.stringify(o)); }

  function load() {
    var s = clone(DEFAULT_STATE);
    try {
      var raw = localStorage.getItem(STORE_KEY) || localStorage.getItem(OLD_KEY);
      if (!raw) return s;
      var got = JSON.parse(raw);
      if (!got || typeof got !== 'object') return s;
      if (typeof got.peakColor === 'string') s.peakColor = got.peakColor;
      if (typeof got.offColor === 'string') s.offColor = got.offColor;
      if (got.show && typeof got.show === 'object') {
        for (var k in s.show) if (got.show[k] !== undefined) s.show[k] = !!got.show[k];
      }
      if (got.collapsed !== undefined) s.collapsed = !!got.collapsed;
      if (got.railSide === 'left' || got.railSide === 'right') s.railSide = got.railSide;
      if (typeof got.railTop === 'number') s.railTop = got.railTop;
      if (got.pos && typeof got.pos.x === 'number') s.pos = { x: got.pos.x, y: got.pos.y };
      if (got.holidayKey) s.holidayKey = String(got.holidayKey);
      if (got.calc && typeof got.calc === 'object') {
        ['hit', 'miss', 'out'].forEach(function (key2) {
          if (typeof got.calc[key2] === 'number') s.calc[key2] = got.calc[key2];
        });
      }
    } catch (e) {}
    return s;
  }
  function save() {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(S)); } catch (e) {}
  }

  /* ------------------------------------------------------------------ */
  /* DOM                                                                */
  /* ------------------------------------------------------------------ */

  var host = document.createElement('div');
  host.setAttribute('data-dsh-tariff-panel', '');
  host.style.cssText = 'position:fixed;top:0;left:0;width:0;height:0;z-index:2147483000;';
  var shadow = host.attachShadow ? host.attachShadow({ mode: 'open' }) : host;

  var CSS = [
    ':host{all:initial}',
    '.tp{position:fixed;z-index:2147483000;font:12px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif;color:#e8ecef}',
    '.card{width:286px;box-sizing:border-box;background:#1d2125;border:1px solid #333a40;border-radius:12px;',
    'box-shadow:0 12px 32px rgba(0,0,0,.38);overflow:hidden;user-select:none;transition:box-shadow .18s,opacity .18s}',
    '.card.snap{box-shadow:0 0 0 2px #4d95e8,0 12px 32px rgba(0,0,0,.38);opacity:.92}',
    '.hd{display:flex;align-items:center;gap:8px;padding:9px 10px 8px 12px;cursor:grab;background:#22272c;border-bottom:1px solid #2f363c}',
    '.hd:active{cursor:grabbing}',
    '.ttl{flex:1;font-size:12px;font-weight:600;letter-spacing:.2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
    '.pill{font-size:11px;font-weight:600;padding:1px 8px;border-radius:999px;white-space:nowrap;border:1px solid transparent}',
    '.pill.peak{background:#4a2020;color:#ff9c94;border-color:#7a3131}',
    '.pill.off{background:#123a28;color:#8ef0c0;border-color:#1d6a49}',
    '.ibtn{width:20px;height:20px;line-height:18px;text-align:center;border-radius:6px;border:1px solid #3a4249;',
    'background:#2a3137;color:#b9c2c9;font-size:13px;cursor:pointer;padding:0;flex:none}',
    '.ibtn:hover{background:#343d44;color:#fff}',
    '.bd{padding:10px 12px 12px;max-height:calc(100vh - 86px);overflow-y:auto;overscroll-behavior:contain}',
    '.bd::-webkit-scrollbar{width:6px}',
    '.bd::-webkit-scrollbar-thumb{background:#3a4249;border-radius:3px}',
    '.pane+.pane{margin-top:10px;padding-top:10px;border-top:1px solid #2b3238}',
    '.pane[hidden]{display:none}',
    '.muted{color:#98a3ac;font-size:11px}',
    '.big{font-size:15px;font-weight:600;letter-spacing:.2px}',
    '.row{display:flex;align-items:baseline;justify-content:space-between;gap:8px}',
    '.seg-name{font-size:11px;color:#9aa5ad}',
    '.bars{display:flex;align-items:flex-end;gap:2px;height:34px;margin-top:9px;padding:0 0 3px;',
    'border-bottom:1px solid #333a40}',
    '.bar{flex:1;min-width:0;height:12px;border-radius:2px 2px 1px 1px;background:var(--tp-off,#2a9d6b);transition:background-color .3s}',
    '.bar.p{height:30px;background:var(--tp-peak,#c25050)}',
    '.bar.now{box-shadow:0 0 0 1.5px #e8ecef}',
    '.bnote{margin-top:5px;font-size:10px;color:#7f8a93}',
    '.scale{display:flex;justify-content:space-between;margin-top:3px;color:#7f8a93;font-size:10px}',
    '.phases{display:flex;flex-wrap:wrap;gap:4px;margin-top:7px}',
    '.chip{display:inline-flex;align-items:center;gap:4px;padding:1px 6px;border-radius:5px;font-size:10.5px;',
    'border:1px solid #3a4249;background:#262c31;color:#c8d0d6}',
    '.chip .k{width:6px;height:6px;border-radius:2px;display:inline-block}',
    '.chip.is-off .k{background:var(--tp-off,#2a9d6b)}',
    '.chip.is-peak .k{background:var(--tp-peak,#c25050)}',
    'table.prices{width:100%;border-collapse:collapse;margin-top:4px}',
    'table.prices th,table.prices td{padding:3px 0;text-align:right;font-variant-numeric:tabular-nums}',
    'table.prices th{color:#8b969e;font-weight:500;font-size:11px}',
    'table.prices td:first-child,table.prices th:first-child{text-align:left;color:#c3ccd2}',
    '.c-off{color:#7fe0b4}.c-peak{color:#ff9c94}',
    '.fields{display:flex;gap:6px;margin-top:5px}',
    '.field{flex:1;min-width:0}',
    '.field label{display:block;font-size:10px;color:#8b969e;margin-bottom:2px}',
    '.field input{width:100%;box-sizing:border-box;background:#262c31;border:1px solid #3a4249;border-radius:6px;',
    'color:#e8ecef;font:inherit;font-size:11px;padding:2px 5px;outline:none}',
    '.field input:focus{border-color:#4d95e8}',
    '.calc-out{display:flex;justify-content:space-between;margin-top:6px;font-size:11px}',
    '.advice{margin-top:5px;font-size:10.5px;color:#98a3ac}',
    '.checkline{display:flex;align-items:center;gap:6px;margin-top:8px;font-size:10.5px;color:#98a3ac}',
    '.checkline input{accent-color:#2a9d6b;margin:0}',
    '.settings{margin-top:9px;padding-top:9px;border-top:1px dashed #3a4249}',
    '.settings[hidden]{display:none}',
    '.set-row{display:flex;align-items:center;justify-content:space-between;gap:6px;margin-bottom:5px;font-size:11px;color:#c3ccd2}',
    '.set-row:last-child{margin-bottom:0}',
    '.showlist{display:grid;grid-template-columns:1fr 1fr;gap:3px 8px;margin:2px 0 7px}',
    '.showlist label{display:flex;align-items:center;gap:5px;font-size:11px;color:#c3ccd2;cursor:pointer}',
    '.showlist input{accent-color:#4d95e8;margin:0}',
    '.colors{display:flex;gap:10px;align-items:center}',
    '.colors label{display:flex;align-items:center;gap:4px;font-size:11px;color:#c3ccd2}',
    '.colors input[type=color]{width:26px;height:18px;padding:0;border:1px solid #3a4249;border-radius:4px;background:none;cursor:pointer}',
    '.btn{font:inherit;font-size:10.5px;padding:2px 8px;border-radius:6px;border:1px solid #3a4249;background:#2a3137;',
    'color:#c3ccd2;cursor:pointer}',
    '.btn:hover{background:#343d44;color:#fff}',
    '.rail{position:fixed;right:0;top:38%;width:34px;padding:8px 0 9px;border-radius:10px 0 0 10px;',
    'background:#1d2125;border:1px solid #333a40;border-right:none;box-shadow:0 8px 22px rgba(0,0,0,.35);',
    'display:none;flex-direction:column;align-items:center;gap:6px;cursor:pointer;color:#e8ecef;user-select:none;opacity:0}',
    '.rail.on{display:flex;opacity:1;animation:tp-rail-in .26s cubic-bezier(.22,.9,.24,1)}',
    '.rail.left{left:0;right:auto;border-radius:0 10px 10px 0;border-left:none;border-right:1px solid #333a40}',
    '.rail.on.left{animation-name:tp-rail-in-left}',
    '@keyframes tp-rail-in{from{opacity:0;transform:translateX(18px)}to{opacity:1;transform:none}}',
    '@keyframes tp-rail-in-left{from{opacity:0;transform:translateX(-18px)}to{opacity:1;transform:none}}',
    '.rail .dot{width:10px;height:10px;border-radius:50%}',
    '.rail .dot.off{background:var(--tp-off,#2a9d6b)}',
    '.rail .dot.peak{background:var(--tp-peak,#c25050)}',
    '.rail .vtext{writing-mode:vertical-rl;font-size:10.5px;color:#b9c2c9;letter-spacing:1px}',
    '@media (prefers-color-scheme: light){',
    '.card{background:#fff;border-color:#dfe4e8;box-shadow:0 10px 26px rgba(15,23,32,.14);color:#1f2933}',
    '.hd{background:#f7f9fa;border-bottom-color:#e6ebef}',
    '.ibtn{background:#eef2f5;border-color:#d7dee4;color:#4d5a64}',
    '.ibtn:hover{background:#e3e9ee;color:#1f2933}',
    '.muted,.seg-name,.advice{color:#68737d}',
    '.band{background:#e6ebef}',
    '.bars{background:transparent;border-bottom-color:#e2e8ec}',
    '.bar.now{box-shadow:0 0 0 1.5px #1f2933}',
    '.scale{color:#7a858f}',
    '.chip{background:#f2f5f7;border-color:#dfe4e8;color:#3c4852}',
    '.seg.off{background:var(--tp-off,#0b7a4b)}.seg.peak{background:var(--tp-peak,#b0342a)}',
    'table.prices td:first-child{color:#3c4852}table.prices th{color:#7a858f}',
    '.c-off{color:#0b7a4b}.c-peak{color:#b0342a}',
    '.field input{background:#fff;border-color:#d7dee4;color:#1f2933}',
    '.settings{border-top-color:#dfe4e8}',
    '.set-row,.showlist label,.colors label{color:#3c4852}',
    '.btn{background:#f2f5f7;border-color:#dfe4e8;color:#3c4852}',
    '.btn:hover{background:#e6ebef;color:#1f2933}',
    '.rail{background:#fff;border-color:#dfe4e8;color:#1f2933}',
    '.rail.left{border-right-color:#dfe4e8}',
    '.rail .vtext{color:#4d5a64}',
    '.pill.peak{background:#fbe9e7;color:#a83a2d;border-color:#f0c2bb}',
    '.pill.off{background:#e2f7ec;color:#0b6b41;border-color:#a9e2c6}',
    '}',
    '@media (prefers-reduced-motion: reduce){',
    '.rail.on{animation:none}',
    '.card{transition:none}',
    '}'
  ].join('');

  var style = document.createElement('style');
  style.textContent = CSS;
  shadow.appendChild(style);

  var root = document.createElement('div');
  root.className = 'tp';
  root.innerHTML = [
    '<div class="card" id="tp-card">',
    '  <div class="hd" id="tp-hd">',
    '    <span class="ttl">DeepSeek-Flash 峰谷价目</span>',
    '    <span class="pill off" id="tp-pill">闲时</span>',
    '    <button class="ibtn" id="tp-set" title="显示设置">⚙</button>',
    '    <button class="ibtn" id="tp-min" title="最小化到侧边">–</button>',
    '  </div>',
    '  <div class="bd">',
    '    <div class="pane" id="tp-pane-status">',
    '      <div class="row"><span class="seg-name" id="tp-scheme">—</span></div>',
    '      <div class="row"><span class="big" id="tp-count">—</span></div>',
    '      <div class="muted" id="tp-hint">—</div>',
    '      <div class="muted" id="tp-today">—</div>',
    '    </div>',
    '    <div class="pane" id="tp-pane-timeline">',
    '      <div class="row"><span class="seg-name">今日时段 · 北京时间</span><span class="seg-name" id="tp-legend">—</span></div>',
    '      <div class="bars" id="tp-bars"></div>',
    '      <div class="scale"><span>00:00</span><span>06:00</span><span>12:00</span><span>18:00</span><span>24:00</span></div>',
    '      <div class="bnote" id="tp-bnote">—</div>',
    '    </div>',
    '    <div class="pane" id="tp-pane-prices">',
    '      <div class="row"><span class="seg-name">价目（USD / 1M tokens）</span></div>',
    '      <table class="prices">',
    '        <thead><tr><th>项目</th><th>闲时</th><th>峰时</th></tr></thead>',
    '        <tbody>',
    '          <tr><td>输入·缓存命中</td><td class="c-off">$0.003</td><td class="c-peak">$0.006</td></tr>',
    '          <tr><td>输入·未命中</td><td class="c-off">$0.15</td><td class="c-peak">$0.30</td></tr>',
    '          <tr><td>输出</td><td class="c-off">$0.60</td><td class="c-peak">$1.20</td></tr>',
    '        </tbody>',
    '      </table>',
    '    </div>',
    '    <div class="pane" id="tp-pane-calc">',
    '      <div class="row"><span class="seg-name">成本估算（万 tokens）</span></div>',
    '      <div class="fields">',
    '        <div class="field"><label>命中输入</label><input id="tp-hit" inputmode="decimal" value="30"></div>',
    '        <div class="field"><label>未命中</label><input id="tp-miss" inputmode="decimal" value="5"></div>',
    '        <div class="field"><label>输出</label><input id="tp-out" inputmode="decimal" value="3"></div>',
    '      </div>',
    '      <div class="calc-out"><span class="c-off" id="tp-cost-off">—</span><span class="c-peak" id="tp-cost-peak">—</span></div>',
    '      <div class="advice" id="tp-advice">—</div>',
    '      <label class="checkline" id="tp-holiday-line"><input type="checkbox" id="tp-holiday"> 今天按法定节假日算（全闲时）</label>',
    '    </div>',
    '    <div class="settings" id="tp-settings" hidden>',
    '      <div class="seg-name" style="margin-bottom:4px">显示项目</div>',
    '      <div class="showlist">',
    '        <label><input type="checkbox" data-show="countdown"> 状态与倒计时</label>',
    '        <label><input type="checkbox" data-show="timeline"> 时间轴</label>',
    '        <label><input type="checkbox" data-show="prices"> 价目表</label>',
    '        <label><input type="checkbox" data-show="calc"> 成本估算</label>',
    '        <label><input type="checkbox" data-show="holiday"> 节假日开关</label>',
    '        <label><input type="checkbox" data-show="notes"> 注释文字</label>',
    '      </div>',
    '      <div class="set-row"><span>颜色</span><span class="colors">',
    '        <label>闲 <input type="color" id="tp-col-off"></label>',
    '        <label>峰 <input type="color" id="tp-col-peak"></label>',
    '      </span></div>',
    '      <div class="set-row"><span>恢复默认</span><button class="btn" id="tp-reset">重置</button></div>',
    '    </div>',
    '  </div>',
    '</div>',
    '<div class="rail" id="tp-rail" title="展开峰谷价目">',
    '  <span class="dot off" id="tp-rail-dot"></span>',
    '  <span class="vtext" id="tp-rail-text">闲时</span>',
    '  <span class="vtext" id="tp-rail-time">—</span>',
    '</div>'
  ].join('\n');
  shadow.appendChild(root);

  var $ = function (id) { return shadow.getElementById(id); };
  var card = $('tp-card');
  var hd = $('tp-hd');
  var pill = $('tp-pill');
  var settingsEl = $('tp-settings');
  var barsEl = $('tp-bars');
  var rail = $('tp-rail');

  /* ------------------------------------------------------------------ */
  /* 外观：颜色/可见项/位置/最小化                                         */
  /* ------------------------------------------------------------------ */

  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }

  function applyShow() {
    $('tp-pane-status').hidden = !S.show.countdown;
    $('tp-pane-timeline').hidden = !S.show.timeline;
    $('tp-pane-prices').hidden = !S.show.prices;
    $('tp-pane-calc').hidden = !S.show.calc;
    $('tp-holiday-line').hidden = !S.show.holiday;
    ['tp-hint', 'tp-today', 'tp-bnote', 'tp-advice'].forEach(function (id) {
      var el = $(id);
      if (el) el.hidden = !S.show.notes;
    });
    shadow.querySelectorAll('[data-show]').forEach(function (el) {
      el.checked = !!S.show[el.getAttribute('data-show')];
    });
  }

  var animating = false;
  var reducedMotion = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);

  function placeCard() {
    var x = S.pos ? S.pos.x : window.innerWidth - 304;
    var y = S.pos ? S.pos.y : 96;
    card.style.position = 'fixed';
    card.style.left = clamp(x, 4, Math.max(4, window.innerWidth - 294)) + 'px';
    card.style.top = clamp(y, 4, Math.max(4, window.innerHeight - 80)) + 'px';
  }

  function showRail() {
    var top = typeof S.railTop === 'number' ? S.railTop : window.innerHeight * 0.38;
    rail.style.top = clamp(top, 40, Math.max(40, window.innerHeight - 140)) + 'px';
    rail.classList.toggle('left', S.railSide === 'left');
    rail.classList.add('on');
  }

  function hideRail() {
    rail.classList.remove('on');
  }

  function applyShell() {
    root.style.setProperty('--tp-peak', S.peakColor);
    root.style.setProperty('--tp-off', S.offColor);
    applyShow();
    if (animating) return;
    if (S.collapsed) {
      card.hidden = true;
      showRail();
    } else {
      card.hidden = false;
      placeCard();
      hideRail();
    }
  }

  /** Web Animations 封装：低动效偏好/不支持时返回 null，走瞬时切换 */
  function animateCard(frames, dur) {
    if (reducedMotion || !card.animate) return null;
    try {
      return card.animate(frames, { duration: dur, easing: 'cubic-bezier(.22,.9,.24,1)', fill: 'forwards' });
    } catch (e) {
      return null;
    }
  }

  function settle(anim) {
    animating = false;
    if (anim) { try { anim.cancel(); } catch (e) {} }
    applyShell();
  }

  /**
   * 动画结束（到点）再切换 DOM 状态。
   * 不仅依赖 animation.finished —— 窗口被遮挡/最小化时渲染层可能不推进动画时间轴，
   * promise 会一直不 resolve，导致 animating 卡死、面板再也打不开；故加定时器兜底。
   */
  function armSettle(anim, dur) {
    var done = false;
    function finishOnce() {
      if (done) return;
      done = true;
      settle(anim);
    }
    if (anim) {
      anim.finished.then(finishOnce, finishOnce);
      setTimeout(finishOnce, dur + 60);
    } else {
      finishOnce();
    }
  }

  /** 收成侧栏细条：卡片先滑向最近边缘并淡出，细条再从边缘滑入 */
  function collapseTo(side, y) {
    if (animating) return;
    S.collapsed = true;
    S.railSide = side === 'left' ? 'left' : 'right';
    if (typeof y === 'number') S.railTop = y;
    save();
    animating = true;
    var dx = S.railSide === 'left' ? -46 : 46;
    var a = animateCard([
      { transform: 'none', opacity: 1 },
      { transform: 'translateX(' + dx + 'px)', opacity: 0 }
    ], 230);
    armSettle(a, 230);
  }

  /** 从侧栏展开：卡片从贴边处轻推出来并淡入 */
  function expandTo(side, y) {
    if (animating) return;
    S.collapsed = false;
    var py = typeof y === 'number' ? y : (S.pos ? S.pos.y : 96);
    S.pos = side === 'left' ? { x: 12, y: py } : { x: Math.max(4, window.innerWidth - 300), y: py };
    save();
    animating = true;
    hideRail();
    card.hidden = false;
    placeCard();
    var dx = side === 'left' ? -30 : 30;
    var a = animateCard([
      { transform: 'translateX(' + dx + 'px)', opacity: 0 },
      { transform: 'none', opacity: 1 }
    ], 260);
    armSettle(a, 260);
  }

  /** 距页面左右边界的吸附判定：返回 null | 'left' | 'right' */
  function edgeProximity() {
    var r = card.getBoundingClientRect();
    var gapRight = window.innerWidth - r.right;
    var gapLeft = r.left;
    var SNAP = 26;
    if (gapRight <= SNAP && gapRight <= gapLeft) return 'right';
    if (gapLeft <= SNAP) return 'left';
    return null;
  }

  /* ------------------------------------------------------------------ */
  /* 渲染                                                               */
  /* ------------------------------------------------------------------ */

  function hourAt(d, h) {
    return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), h, 0, 0));
  }

  function renderTimeline(d) {
    var nowH = d.getUTCHours();
    var peakCount = 0;
    var html = '';
    for (var h = 0; h < 24; h++) {
      var peak = isPeak(hourAt(d, h));
      if (peak) peakCount++;
      html += '<div class="bar' + (peak ? ' p' : '') + (h === nowH ? ' now' : '') + '" title="' +
        fmtClock(h * 60) + ' · ' + (peak ? '峰时 2×' : '闲时 1×') + '"></div>';
    }
    barsEl.innerHTML = html;
    $('tp-legend').textContent = '现在 ' + fmtClock(minuteOfDay(d));
    $('tp-bnote').textContent = peakCount
      ? '每根 = 1 小时，高柱为峰时 2×，细框为当前小时'
      : '今天全闲时 · 24 小时都按 1× 计';
    return 24;
  }

  function renderStatus(d) {
    var tariff = tariffAt(d);
    var peak = tariff === 'peak';
    pill.className = 'pill ' + (peak ? 'peak' : 'off');
    pill.textContent = peak ? '峰时' : '闲时';
    $('tp-rail-dot').className = 'dot ' + (peak ? 'peak' : 'off');
    $('tp-rail-text').textContent = peak ? '峰时' : '闲时';

    var scheme;
    if (isWeekend(d)) scheme = '周末 · 全天闲时';
    else if (isHolidayNow(d)) scheme = '法定节假日 · 全天闲时';
    else scheme = '工作日 · 峰 09–12 / 14–18';
    $('tp-scheme').textContent = scheme;

    var cur = PRICES[peak ? 'peak' : 'off'];
    $('tp-today').textContent = '当前输入 ' + usd(cur.miss) + ' · 输出 ' + usd(cur.out) + ' / 1M';

    var ns = nextSwitch(d);
    var countText, hintText;
    if (!ns) {
      countText = '—';
      hintText = '';
    } else if (ns.tariff === 'peak') {
      countText = '距进入峰时 ' + fmtDur(ns.ms);
      hintText = '现在跑按闲时价，' + fmtClock(ns.clock) + ' 起翻倍';
    } else {
      countText = '距回到闲时 ' + fmtDur(ns.ms);
      hintText = '现在跑按峰时价，等 ' + fmtDur(ns.ms) + ' 省一半';
    }
    $('tp-count').textContent = countText;
    $('tp-hint').textContent = hintText;
    $('tp-rail-time').textContent = ns ? fmtDur(ns.ms) : '—';
  }

  function num(v, dflt) {
    var n = Number(String(v).replace(/[^\d.\-]/g, ''));
    return isFinite(n) && n >= 0 ? n : dflt;
  }

  function renderCalc(d) {
    var hit = num($('tp-hit').value, 30);
    var miss = num($('tp-miss').value, 5);
    var out = num($('tp-out').value, 3);
    var off = costOf(hit, miss, out, 'off');
    var peak = costOf(hit, miss, out, 'peak');
    $('tp-cost-off').textContent = '闲时 ' + usd(off) + '（' + cny(off * RATE) + '）';
    $('tp-cost-peak').textContent = '峰时 ' + usd(peak) + '（' + cny(peak * RATE) + '）';

    var delta = Math.abs(peak - off);
    $('tp-advice').textContent = isPeak(d)
      ? '现在跑：' + usd(peak) + '，已处于峰时，等到闲时可省 ' + usd(delta)
      : '现在跑：' + usd(off) + '，已处于闲时，峰时会多花 ' + usd(delta);
    $('tp-holiday').checked = isHolidayNow(d);
  }

  function paint() {
    var d = bjDate();
    applyShell();
    renderStatus(d);
    renderTimeline(d);
    renderCalc(d);
  }

  /* ------------------------------------------------------------------ */
  /* 交互                                                               */
  /* ------------------------------------------------------------------ */

  var drag = null;
  var pending = null;
  var rafId = 0;
  var raf = window.requestAnimationFrame
    ? function (fn) { return window.requestAnimationFrame(fn); }
    : function (fn) { return setTimeout(fn, 16); };
  var rafCancel = window.cancelAnimationFrame
    ? function (id) { window.cancelAnimationFrame(id); }
    : function (id) { clearTimeout(id); };

  function stopAnimations() {
    if (!animating) return;
    animating = false;
    if (card.getAnimations) {
      card.getAnimations().forEach(function (a) { try { a.cancel(); } catch (err) {} });
    }
    applyShell();
  }

  hd.addEventListener('pointerdown', function (e) {
    if (e.target.closest && e.target.closest('.ibtn')) return;
    stopAnimations();
    var r = card.getBoundingClientRect();
    drag = { dx: e.clientX - r.left, dy: e.clientY - r.top, snap: null };
    card.style.willChange = 'left,top';
    card.classList.remove('snap');
    try { hd.setPointerCapture(e.pointerId); } catch (err) {}
    e.preventDefault();
  });
  hd.addEventListener('pointermove', function (e) {
    if (!drag) return;
    pending = {
      x: clamp(e.clientX - drag.dx, 4, Math.max(4, window.innerWidth - 294)),
      y: clamp(e.clientY - drag.dy, 4, Math.max(4, window.innerHeight - 80))
    };
    if (rafId) return;
    // 每帧只写一次 left/top，拖动更顺（避免 pointermove 高频触发重排）
    rafId = raf(function () {
      rafId = 0;
      if (!drag || !pending) return;
      S.pos = pending;
      pending = null;
      card.style.left = S.pos.x + 'px';
      card.style.top = S.pos.y + 'px';
      // 贴近页面左右边界时高亮提示，松手即吸附成侧栏细条
      drag.snap = edgeProximity();
      card.classList.toggle('snap', !!drag.snap);
    });
  });
  hd.addEventListener('pointerup', function (e) {
    if (!drag) return;
    if (rafId) { rafCancel(rafId); rafId = 0; }
    pending = null;
    card.style.willChange = '';
    var snap = drag.snap || edgeProximity();
    drag = null;
    card.classList.remove('snap');
    try { hd.releasePointerCapture(e.pointerId); } catch (err) {}
    if (snap) collapseTo(snap, S.pos ? S.pos.y : null);
    else save();
  });
  hd.addEventListener('pointercancel', function (e) {
    if (!drag) return;
    if (rafId) { rafCancel(rafId); rafId = 0; }
    pending = null;
    card.style.willChange = '';
    drag = null;
    card.classList.remove('snap');
    try { hd.releasePointerCapture(e.pointerId); } catch (err) {}
    save();
  });

  $('tp-min').addEventListener('click', function () {
    collapseTo('right', S.pos ? S.pos.y : null);
  });
  rail.addEventListener('click', function () {
    // 从哪一侧展开，就贴着那一侧回来
    expandTo(S.railSide === 'left' ? 'left' : 'right', S.railTop);
  });

  $('tp-set').addEventListener('click', function () {
    settingsEl.hidden = !settingsEl.hidden;
  });

  shadow.querySelectorAll('[data-show]').forEach(function (el) {
    el.addEventListener('change', function () {
      S.show[el.getAttribute('data-show')] = el.checked;
      applyShow();
      save();
    });
  });

  $('tp-col-off').addEventListener('input', function () {
    S.offColor = this.value;
    root.style.setProperty('--tp-off', S.offColor);
    save();
  });
  $('tp-col-peak').addEventListener('input', function () {
    S.peakColor = this.value;
    root.style.setProperty('--tp-peak', S.peakColor);
    save();
  });
  $('tp-reset').addEventListener('click', function () {
    S.peakColor = DEFAULT_STATE.peakColor;
    S.offColor = DEFAULT_STATE.offColor;
    S.calc = clone(DEFAULT_STATE.calc);
    $('tp-hit').value = S.calc.hit;
    $('tp-miss').value = S.calc.miss;
    $('tp-out').value = S.calc.out;
    $('tp-col-off').value = S.offColor;
    $('tp-col-peak').value = S.peakColor;
    paint();
    save();
  });

  ['tp-hit', 'tp-miss', 'tp-out'].forEach(function (id) {
    $(id).addEventListener('input', function () {
      S.calc.hit = num($('tp-hit').value, 0);
      S.calc.miss = num($('tp-miss').value, 0);
      S.calc.out = num($('tp-out').value, 0);
      renderCalc(bjDate());
      save();
    });
  });

  $('tp-holiday').addEventListener('change', function () {
    var d = bjDate();
    S.holidayKey = this.checked ? dayKey(d) : null;
    paint();
    save();
  });

  /* ------------------------------------------------------------------ */
  /* 启动                                                               */
  /* ------------------------------------------------------------------ */

  function attach() {
    if (!document.body) return setTimeout(attach, 60);
    if (!/^#[0-9a-f]{6}$/i.test(S.offColor)) S.offColor = DEFAULT_STATE.offColor;
    if (!/^#[0-9a-f]{6}$/i.test(S.peakColor)) S.peakColor = DEFAULT_STATE.peakColor;
    $('tp-hit').value = S.calc.hit;
    $('tp-miss').value = S.calc.miss;
    $('tp-out').value = S.calc.out;
    $('tp-col-off').value = S.offColor;
    $('tp-col-peak').value = S.peakColor;
    document.body.appendChild(host);
    paint();
    setInterval(paint, 15000);
    document.addEventListener('visibilitychange', function () {
      if (!document.hidden) paint();
    });
    window.addEventListener('resize', applyShell);
  }

  window.__DSH_TARIFF_API__ = {
    PRICES: PRICES,
    RATE: RATE,
    PEAK_RANGES: PEAK_RANGES,
    state: state,
    isPeak: isPeak,
    tariffAt: tariffAt,
    nextSwitch: nextSwitch,
    segmentsFor: segmentsFor,
    dayKey: function () { return dayKey(bjDate()); },
    usd: usd,
    cny: cny,
    fmtDur: fmtDur,
    costOf: costOf,
    paint: paint,
    shadow: shadow
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', attach);
  } else {
    attach();
  }
})();
