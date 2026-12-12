/*
 * questions.js — seed・出題計画・問題の型・ヒント・完成した証明（DOM を使わない）
 *
 * 型ごとに「役割名」（A,B,C…）で図と事実を作り、最後に seed で頂点名を付けかえる。
 * 判定に使うキーは役割名のまま（画面に出る文字だけを付けかえる）。
 * 問題文・図・パーツ・ヒント・完成した証明は、同じ生成値（params）から作る。
 */
(function (root) {
  'use strict';
  const M = root.ProofModel || (typeof require === 'function' ? require('./domain-model.js') : null);

  const COURSE_ID = 'entrance-proof-block';
  const SCHEMA_VERSION = 1;
  const RNG_VERSION = 'mulberry32-v1';
  const MAX_RETRY = 50;

  /* ---------- seed（共通仕様7章） ---------- */
  function mulberry32(a) {
    let s = a >>> 0;
    return function () {
      s = (s + 0x6D2B79F5) >>> 0;
      let t = s;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function utf8(str) {
    if (typeof TextEncoder !== 'undefined') return new TextEncoder().encode(str);
    const out = []; const s = unescape(encodeURIComponent(str));
    for (let i = 0; i < s.length; i++) out.push(s.charCodeAt(i));
    return out;
  }
  // 各要素を UTF-8 文字列にし、長さ接頭辞（{byteLength}:{value}）で連結してから FNV-1a 32bit
  function fnv1a(parts) {
    let joined = '';
    for (const v of parts) {
      const s = typeof v === 'number' ? String(v >>> 0) : String(v);
      joined += utf8(s).length + ':' + s;
    }
    let h = 0x811c9dc5;
    for (const b of utf8(joined)) { h ^= b; h = Math.imul(h, 0x01000193) >>> 0; }
    return h >>> 0;
  }
  function canonicalJSON(v) {
    if (Array.isArray(v)) return '[' + v.map(canonicalJSON).join(',') + ']';
    if (v && typeof v === 'object') return '{' + Object.keys(v).sort().map(k => JSON.stringify(k) + ':' + canonicalJSON(v[k])).join(',') + '}';
    if (typeof v === 'number') return JSON.stringify(Math.round(v * 1e9) / 1e9);
    return JSON.stringify(v);
  }
  function makeRng(seed) {
    const f = mulberry32(seed);
    const r = {
      next: f,
      R: (a, b) => a + (b - a) * f(),
      int: (a, b) => a + Math.floor(f() * (b - a + 1)),
      pick: arr => arr[Math.floor(f() * arr.length)],
      ranges: list => { const [a, b] = list[Math.floor(f() * list.length)]; return a + (b - a) * f(); },
      shuffle: arr => { const a = arr.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(f() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
    };
    return r;
  }

  /* ---------- 小物 ---------- */
  const P = (x, y) => ({ x, y });
  const lerp = (a, b, t) => P(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t);
  const mid = (a, b) => lerp(a, b, 0.5);
  const dir = deg => P(Math.cos(deg * Math.PI / 180), Math.sin(deg * Math.PI / 180));
  const scale = (v, k) => P(v.x * k, v.y * k);
  const add = (a, b) => P(a.x + b.x, a.y + b.y);
  const rot = (v, deg) => { const c = Math.cos(deg * Math.PI / 180), s = Math.sin(deg * Math.PI / 180); return P(v.x * c - v.y * s, v.x * s + v.y * c); };
  const F = (a, b, reasons, role, msg) => ({ a, b, reasons: [].concat(reasons || []), role: role || 'basic', msg: msg || '' });
  class Reject extends Error {}
  const need = (cond, why) => { if (!cond) throw new Reject(why); };

  /* ---------- 問題の型（math-education-expert 検証済み。設計メモの記号どおり） ---------- */
  // 図は y 軸が下向き（画面と同じ）。
  const TYPES = {
    G1: {
      family: 'cong', tags: ['parallel', 'vertical'], fixed: ['O'],
      gen(r) {
        const w = r.R(5, 7), h = r.R(3, 4), dx = r.R(1, 2.5), t = r.ranges([[0.2, 0.4], [0.6, 0.8]]);
        const A = P(dx, 0), B = P(0, h), C = P(w, h), D = P(w + dx, 0), O = mid(A, C), E = lerp(A, B, t), Fp = P(2 * O.x - E.x, 2 * O.y - E.y);
        return {
          params: { w, h, dx, t }, pts: { A, B, C, D, O, E, F: Fp },
          lines: [['A', 'E', 'B'], ['D', 'F', 'C'], ['A', 'O', 'C'], ['B', 'O', 'D'], ['E', 'O', 'F'], ['A', 'D'], ['B', 'C']],
          segs: [['A', 'B'], ['B', 'C'], ['C', 'D'], ['D', 'A'], ['A', 'C'], ['B', 'D'], ['E', 'F']], marks: [],
          target: { L: 'AOE', R: 'COF' },
          facts: [F('AO', 'CO', 'pg-diag'), F('∠OAE', '∠OCF', 'alt'), F('∠AOE', '∠COF', 'vertical'), F('∠OEA', '∠OFC', 'alt'), F('BO', 'DO', 'pg-diag')],
          conclusion: { kind: 'eq', a: 'OE', b: 'OF', cr: 'cong-side' },
          canon: [['eq', 'AO', 'CO', 'pg-diag'], ['eq', '∠OAE', '∠OCF', 'alt'], ['eq', '∠AOE', '∠COF', 'vertical']], cond: 'ASA',
          parts: { tri: ['AOE', 'COF', 'CFO', 'BOE'], el: ['AO', 'CO', 'OE', 'OF', 'BO', 'DO', '∠OAE', '∠OCF', '∠AOE', '∠COF', '∠OEA', '∠OFC'], reasons: ['pg-diag', 'alt', 'vertical', 'corr', 'pg-side', 'hyp'], conds: ['ASA', 'SAS', 'SSS'], creasons: ['cong-side', 'cong-angle'] },
          prompt: '平行四辺形{ABCD}の対角線の交点を{O}とします。{O}を通る直線が辺{AB}、{DC}と交わる点を、それぞれ{E}、{F}とします。このとき、{OE}＝{OF} となることを証明します。',
          focus: '平行四辺形では {AB}∥{DC} です。対角線の交点{O}のまわりにも注目しよう。'
        };
      }
    },
    G3: {
      family: 'cong', tags: ['equilateral'],
      gen(r) {
        const L = 8, t = r.ranges([[0.3, 0.44], [0.56, 0.7]]);
        const A = P(0, 0), B = P(L, 0), C = P(t * L, 0);
        const D = add(A, rot(P(C.x - A.x, 0), -60)), E = add(C, rot(P(B.x - C.x, 0), -60));
        return {
          params: { t }, pts: { A, B, C, D, E },
          lines: [['A', 'C', 'B']],
          segs: [['A', 'B'], ['A', 'D'], ['D', 'C'], ['C', 'E'], ['E', 'B'], ['A', 'E'], ['D', 'B']], marks: [],
          target: { L: 'ACE', R: 'DCB' },
          facts: [F('AC', 'DC', 'eq-tri-side'), F('CE', 'CB', 'eq-tri-side'), F('∠ACE', '∠DCB', 'sum60:DCE'), F('∠ACD', '∠ECB', 'eq-tri-angle')],
          conclusion: { kind: 'eq', a: 'AE', b: 'DB', cr: 'cong-side' },
          canon: [['eq', 'AC', 'DC', 'eq-tri-side'], ['eq', 'CE', 'CB', 'eq-tri-side'], ['eq', '∠ACE', '∠DCB', 'sum60:DCE']], cond: 'SAS',
          parts: { tri: ['ACE', 'DCB', 'BCD', 'AEC'], el: ['AC', 'DC', 'CE', 'CB', 'AE', 'DB', '∠ACE', '∠DCB', '∠ACD', '∠ECB', '∠CAE', '∠CDB'], reasons: ['eq-tri-side', 'sum60:DCE', 'eq-tri-angle', 'vertical', 'hyp'], conds: ['SAS', 'ASA', 'SSS'], creasons: ['cong-side', 'cong-angle'] },
          prompt: '線分{AB}上に点{C}をとり、{AC}、{CB}をそれぞれ1辺とする正三角形{ACD}、{CBE}を、{AB}について同じ側に作ります。このとき、{AE}＝{DB} となることを証明します。',
          focus: '2つの正三角形の辺と、点{C}のまわりの角に注目しよう。'
        };
      }
    },
    G4: {
      family: 'cong', tags: ['square'],
      gen(r) {
        const s = 6, t = r.ranges([[0.2, 0.4], [0.6, 0.8]]);
        const A = P(0, 0), B = P(0, s), C = P(s, s), D = P(s, 0), E = lerp(B, C, t), Fp = lerp(C, D, t);
        return {
          params: { t }, pts: { A, B, C, D, E, F: Fp },
          lines: [['B', 'E', 'C'], ['C', 'F', 'D']],
          segs: [['A', 'B'], ['B', 'C'], ['C', 'D'], ['D', 'A'], ['A', 'E'], ['B', 'F']],
          marks: [{ t: 'tick', a: 'B', b: 'E', n: 1 }, { t: 'tick', a: 'C', b: 'F', n: 1 }],
          target: { L: 'ABE', R: 'BCF' },
          facts: [F('AB', 'BC', 'sq-side'), F('∠ABE', '∠BCF', 'sq-angle'), F('∠ABE', '90', 'sq-angle'), F('∠BCF', '90', 'sq-angle'), F('BE', 'CF', 'hyp')],
          conclusion: { kind: 'eq', a: 'AE', b: 'BF', cr: 'cong-side' },
          canon: [['eq', 'AB', 'BC', 'sq-side'], ['eq', 'BE', 'CF', 'hyp'], ['eq', '∠ABE', '∠BCF', 'sq-angle']], cond: 'SAS',
          parts: { tri: ['ABE', 'BCF', 'BFC', 'AEC'], el: ['AB', 'BC', 'BE', 'CF', 'AE', 'BF', 'EC', '∠ABE', '∠BCF', '∠BAE', '∠CBF', '90'], reasons: ['sq-side', 'sq-angle', 'hyp', 'vertical', 'alt', 'common-side'], conds: ['SAS', 'ASA', 'SSS'], creasons: ['cong-side', 'cong-angle'] },
          prompt: '正方形{ABCD}の辺{BC}上に点{E}、辺{CD}上に点{F}を、{BE}＝{CF} となるようにとります。このとき、{AE}＝{BF} となることを証明します。',
          focus: '正方形の辺と角の性質、そして仮定の {BE}＝{CF} に注目しよう。'
        };
      }
    },
    G5: {
      family: 'cong', tags: ['isosceles'], specified: true,
      gen(r) {
        const h = r.R(3.5, 5), w = r.R(3, 4.5), t = r.R(0.14, 0.36);
        const A = P(0, -h), B = P(-w, 0), C = P(w, 0), D = lerp(B, C, t), E = lerp(C, B, t);
        return {
          params: { h, w, t }, pts: { A, B, C, D, E },
          lines: [['B', 'D', 'E', 'C']],
          segs: [['A', 'B'], ['A', 'C'], ['B', 'C'], ['A', 'D'], ['A', 'E']],
          marks: [{ t: 'tick', a: 'A', b: 'B', n: 1 }, { t: 'tick', a: 'A', b: 'C', n: 1 }, { t: 'tick', a: 'B', b: 'D', n: 2 }, { t: 'tick', a: 'C', b: 'E', n: 2 }],
          target: { L: 'ABD', R: 'ACE' },
          facts: [F('AB', 'AC', 'hyp'), F('BD', 'CE', 'hyp'), F('∠ABD', '∠ACE', 'base-angles')],
          conclusion: { kind: 'eq', a: 'AD', b: 'AE', cr: 'cong-side' },
          canon: [['eq', 'AB', 'AC', 'hyp'], ['eq', 'BD', 'CE', 'hyp'], ['eq', '∠ABD', '∠ACE', 'base-angles']], cond: 'SAS',
          parts: { tri: ['ABD', 'ACE', 'AEC', 'ADE'], el: ['AB', 'AC', 'BD', 'CE', 'AD', 'AE', 'DE', '∠ABD', '∠ACE', '∠BAD', '∠CAE', '∠ADB', '∠AEC'], reasons: ['hyp', 'base-angles', 'common-angle', 'vertical', 'common-side'], conds: ['SAS', 'SSS', 'ASA'], creasons: ['cong-side', 'cong-angle'] },
          prompt: '{AB}＝{AC} の二等辺三角形{ABC}の辺{BC}上に、{BD}＝{CE} となるように点{D}、{E}をとります（{B}、{D}、{E}、{C}の順）。△{ABD} と △{ACE} に注目して、{AD}＝{AE} となることを証明します。',
          focus: '二等辺三角形の2つの底角と、仮定の2つの等式に注目しよう。'
        };
      }
    },
    G6: {
      family: 'cong', tags: ['common-angle'], specified: true, group: 'iso-sides',
      gen(r) {
        const al = r.R(40, 76), L = 6, t = r.R(0.35, 0.65);
        const A = P(0, 0), B = scale(dir(90 + al / 2), L), C = scale(dir(90 - al / 2), L), D = lerp(A, B, t), E = lerp(A, C, t);
        return {
          params: { al, t }, pts: { A, B, C, D, E },
          lines: [['A', 'D', 'B'], ['A', 'E', 'C']],
          segs: [['A', 'B'], ['A', 'C'], ['B', 'C'], ['B', 'E'], ['C', 'D']],
          marks: [{ t: 'tick', a: 'A', b: 'D', n: 2 }, { t: 'tick', a: 'A', b: 'E', n: 2 }],
          target: { L: 'ABE', R: 'ACD' },
          facts: [F('AB', 'AC', 'hyp'), F('AE', 'AD', 'hyp')],
          conclusion: { kind: 'eq', a: 'BE', b: 'CD', cr: 'cong-side' },
          canon: [['eq', 'AB', 'AC', 'hyp'], ['eq', 'AE', 'AD', 'hyp'], ['eq', '∠BAE', '∠CAD', 'common-angle']], cond: 'SAS',
          parts: { tri: ['ABE', 'ACD', 'ADC', 'DBC'], el: ['AB', 'AC', 'AE', 'AD', 'BE', 'CD', 'BC', '∠BAE', '∠CAD', '∠ABE', '∠ACD', '∠AEB', '∠ADC'], reasons: ['hyp', 'common-angle', 'common-side', 'vertical', 'base-angles'], conds: ['SAS', 'SSS', 'ASA'], creasons: ['cong-side', 'cong-angle'] },
          prompt: '{AB}＝{AC} の二等辺三角形{ABC}で、辺{AB}上に点{D}、辺{AC}上に点{E}を、{AD}＝{AE} となるようにとります。△{ABE} と △{ACD} に注目して、{BE}＝{CD} となることを証明します。',
          focus: '2つの三角形は頂点{A}の角を共有しています。仮定の2つの等式にも注目しよう。'
        };
      }
    },
    G7: {
      family: 'cong', tags: ['common-side'],
      gen(r) {
        const a = r.R(2.5, 4), c = r.R(3, 5), w = r.R(2.5, 3.5), y0 = r.R(-a * 0.45, c * 0.3);
        const A = P(0, -a), C = P(0, c), B = P(-w, y0), D = P(w, y0);
        return {
          params: { a, c, w, y0 }, pts: { A, B, C, D },
          lines: [],
          segs: [['A', 'B'], ['B', 'C'], ['C', 'D'], ['D', 'A'], ['A', 'C']],
          marks: [{ t: 'tick', a: 'A', b: 'B', n: 1 }, { t: 'tick', a: 'A', b: 'D', n: 1 }, { t: 'tick', a: 'C', b: 'B', n: 2 }, { t: 'tick', a: 'C', b: 'D', n: 2 }],
          target: { L: 'ABC', R: 'ADC' },
          facts: [F('AB', 'AD', 'hyp'), F('CB', 'CD', 'hyp')],
          conclusion: { kind: 'eq', a: '∠BAC', b: '∠DAC', cr: 'cong-angle' },
          canon: [['eq', 'AB', 'AD', 'hyp'], ['eq', 'CB', 'CD', 'hyp'], ['eq', 'AC', 'AC', 'common-side']], cond: 'SSS',
          parts: { tri: ['ABC', 'ADC', 'ACD', 'BCD'], el: ['AB', 'AD', 'CB', 'CD', 'AC', '∠BAC', '∠DAC', '∠BCA', '∠DCA', '∠ABC', '∠ADC'], reasons: ['hyp', 'common-side', 'common-angle', 'radius', 'vertical'], conds: ['SSS', 'SAS', 'ASA'], creasons: ['cong-angle', 'cong-side'] },
          prompt: '{AB}＝{AD}、{CB}＝{CD} である四角形{ABCD}に、対角線{AC}をひきます。このとき、∠{BAC}＝∠{DAC} となることを証明します。',
          focus: '対角線{AC}で分けた2つの三角形と、仮定の2つの等式に注目しよう。'
        };
      }
    },
    G8: {
      family: 'cong', tags: ['circle'], fixed: ['O'],
      gen(r) {
        const rr = 4, ph = r.ranges([[22, 40], [50, 78]]);
        const O = P(0, 0), A = P(-rr * Math.sin(ph * Math.PI / 180), rr * Math.cos(ph * Math.PI / 180)), B = P(-A.x, A.y), Mp = mid(A, B);
        return {
          params: { ph }, pts: { O, A, B, M: Mp }, circles: [{ c: 'O', r: rr }],
          lines: [['A', 'M', 'B']],
          segs: [['O', 'A'], ['O', 'B'], ['O', 'M'], ['A', 'B']],
          marks: [{ t: 'tick', a: 'A', b: 'M', n: 1 }, { t: 'tick', a: 'B', b: 'M', n: 1 }],
          target: { L: 'OAM', R: 'OBM' },
          facts: [F('OA', 'OB', 'radius'), F('AM', 'BM', 'hyp'), F('∠OAM', '∠OBM', 'base-angles'), F('∠OMA', '90', [], 'derived'), F('∠OMB', '90', [], 'derived')],
          conclusion: { kind: 'eq', a: '∠OMA', b: '∠OMB', cr: 'cong-angle' },
          canon: [['eq', 'OA', 'OB', 'radius'], ['eq', 'AM', 'BM', 'hyp'], ['eq', 'OM', 'OM', 'common-side']], cond: 'SSS',
          parts: { tri: ['OAM', 'OBM', 'OMB', 'OAB'], el: ['OA', 'OB', 'AM', 'BM', 'OM', '∠OAM', '∠OBM', '∠OMA', '∠OMB', '∠AOM', '∠BOM', '90'], reasons: ['radius', 'hyp', 'common-side', 'base-angles', 'common-angle', 'vertical'], conds: ['SSS', 'SAS', 'ASA'], creasons: ['cong-angle', 'cong-side'] },
          prompt: '点{O}を中心とする円で、弦{AB}の中点を{M}とします。このとき、∠{OMA}＝∠{OMB} となることを証明します。',
          focus: '{O}と{A}、{O}と{B}を結ぶ線分は、どちらも円の半径です。'
        };
      }
    },
    G9: {
      family: 'cong', tags: ['common-angle'], group: 'iso-sides',
      gen(r) {
        const al = r.R(40, 76), L = 6, t = r.R(0.35, 0.65);
        const A = P(0, 0), B = scale(dir(90 + al / 2), L), C = scale(dir(90 - al / 2), L), D = lerp(A, B, t), E = lerp(A, C, t);
        return {
          params: { al, t }, pts: { A, B, C, D, E },
          lines: [['A', 'D', 'B'], ['A', 'E', 'C']],
          segs: [['A', 'B'], ['A', 'C'], ['B', 'C'], ['B', 'E'], ['C', 'D']],
          marks: [{ t: 'tick', a: 'A', b: 'B', n: 2 }, { t: 'tick', a: 'A', b: 'C', n: 2 }, { t: 'arc', a: 'A', v: 'B', b: 'E', n: 1 }, { t: 'arc', a: 'A', v: 'C', b: 'D', n: 1 }],
          target: { L: 'ABE', R: 'ACD' },
          facts: [F('AB', 'AC', 'hyp'), F('∠ABE', '∠ACD', 'hyp')],
          conclusion: { kind: 'eq', a: 'AE', b: 'AD', cr: 'cong-side' },
          canon: [['eq', 'AB', 'AC', 'hyp'], ['eq', '∠ABE', '∠ACD', 'hyp'], ['eq', '∠BAE', '∠CAD', 'common-angle']], cond: 'ASA',
          parts: { tri: ['ABE', 'ACD', 'ADC', 'DBC'], el: ['AB', 'AC', 'AE', 'AD', 'BE', 'CD', '∠BAE', '∠CAD', '∠ABE', '∠ACD', '∠AEB', '∠ADC'], reasons: ['hyp', 'common-angle', 'common-side', 'vertical', 'base-angles'], conds: ['ASA', 'SAS', 'SSS'], creasons: ['cong-side', 'cong-angle'] },
          prompt: '{AB}＝{AC} の二等辺三角形{ABC}で、辺{AB}上の点{D}と辺{AC}上の点{E}を、∠{ABE}＝∠{ACD} となるようにとります。このとき、{AE}＝{AD} となることを証明します。',
          focus: '仮定の2つの等式と、頂点{A}の角に注目しよう。'
        };
      }
    },
    G10: {
      family: 'cong', tags: ['circle'],
      gen(r) {
        const rr = 4, u = r.R(28, 62), v = r.R(28, 62);
        need(Math.abs(u - v) >= 12, 'u≒v');
        const sn = d => Math.sin(d * Math.PI / 180), cs = d => Math.cos(d * Math.PI / 180);
        const A = P(-rr * sn(u), -rr * cs(u)), D = P(rr * sn(u), -rr * cs(u)), B = P(-rr * sn(v), rr * cs(v)), C = P(rr * sn(v), rr * cs(v));
        const Pp = M.lineIntersect(A, C, B, D);
        return {
          params: { u, v }, pts: { A, B, C, D, P: Pp, _O: P(0, 0) }, circles: [{ c: '_O', r: rr }],
          lines: [['A', 'P', 'C'], ['B', 'P', 'D']],
          segs: [['A', 'B'], ['D', 'C'], ['A', 'C'], ['B', 'D']],
          marks: [{ t: 'tick', a: 'A', b: 'B', n: 1 }, { t: 'tick', a: 'D', b: 'C', n: 1 }],
          target: { L: 'PAB', R: 'PDC' },
          facts: [F('AB', 'DC', 'hyp'), F('∠PAB', '∠PDC', 'arc:BC'), F('∠PBA', '∠PCD', 'arc:AD'), F('∠APB', '∠DPC', 'vertical')],
          conclusion: { kind: 'eq', a: 'PA', b: 'PD', cr: 'cong-side' },
          canon: [['eq', 'AB', 'DC', 'hyp'], ['eq', '∠PAB', '∠PDC', 'arc:BC'], ['eq', '∠PBA', '∠PCD', 'arc:AD']], cond: 'ASA',
          parts: { tri: ['PAB', 'PDC', 'PCD', 'PAD'], el: ['AB', 'DC', 'PA', 'PD', 'PB', 'PC', '∠PAB', '∠PDC', '∠PBA', '∠PCD', '∠APB', '∠DPC'], reasons: ['hyp', 'arc:BC', 'arc:AD', 'vertical', 'arc:AB', 'arc:CD'], conds: ['ASA', 'SAS', 'SSS'], creasons: ['cong-side', 'cong-angle'] },
          prompt: '円周上に4点{A}、{B}、{C}、{D}がこの順にあり、{AB}＝{DC} です。線分{AC}と{BD}の交点を{P}とします。このとき、{PA}＝{PD} となることを証明します。',
          focus: '同じ弧に対する円周角を探そう。どの弧に対する角かを、弧の両はしの点で確かめよう。'
        };
      }
    },
    G11: {
      family: 'cong', tags: ['right'], fixed: ['O'],
      gen(r) {
        const xoy = r.ranges([[50, 80], [100, 130]]), d = 6, base = r.R(-12, 12);
        const half = xoy / 2, O = P(0, 0);
        const ux = dir(base - half), uy = dir(base + half), up = dir(base);
        const Pp = scale(up, d), H = scale(ux, d * Math.cos(half * Math.PI / 180)), K = scale(uy, d * Math.cos(half * Math.PI / 180));
        const ext = Math.max(1.35, 7.4 / (d * Math.cos(half * Math.PI / 180)));
        const X = scale(H, ext), Y = scale(K, ext);
        return {
          params: { xoy, base }, pts: { O, P: Pp, H, K, X, Y },
          lines: [['O', 'H', 'X'], ['O', 'K', 'Y']],
          segs: [['O', 'X'], ['O', 'Y'], ['O', 'P'], ['P', 'H'], ['P', 'K']],
          marks: [{ t: 'right', a: 'O', v: 'H', b: 'P' }, { t: 'right', a: 'O', v: 'K', b: 'P' }, { t: 'arc', a: 'H', v: 'O', b: 'P', n: 1 }, { t: 'arc', a: 'P', v: 'O', b: 'K', n: 1 }],
          target: { L: 'POH', R: 'POK' },
          facts: [F('∠PHO', '∠PKO', 'hyp'), F('∠PHO', '90', 'hyp'), F('∠PKO', '90', 'hyp'), F('∠POH', '∠POK', 'hyp')],
          conclusion: { kind: 'eq', a: 'PH', b: 'PK', cr: 'cong-side' },
          canon: [['eq', '∠PHO', '∠PKO', 'hyp'], ['eq', 'OP', 'OP', 'common-side'], ['eq', '∠POH', '∠POK', 'hyp']], cond: 'RHA',
          parts: { tri: ['POH', 'POK', 'PKO', 'OPK'], el: ['OP', 'PH', 'PK', 'OH', 'OK', '∠PHO', '∠PKO', '∠POH', '∠POK', '90'], reasons: ['hyp', 'common-side', 'common-angle', 'vertical'], conds: ['RHA', 'RHS', 'ASA', 'SAS'], creasons: ['cong-side', 'cong-angle'] },
          prompt: '∠{XOY}の二等分線上の点{P}から、半直線{OX}、{OY}にそれぞれ垂線{PH}、{PK}をひきます。このとき、{PH}＝{PK} となることを証明します。',
          focus: '直角がある三角形の組です。直角三角形だけに使える合同条件を思い出そう。'
        };
      }
    },
    G12: {
      family: 'cong', tags: ['right', 'isosceles'],
      gen(r) {
        const angA = r.ranges([[35, 55], [65, 85], [95, 110]]), L = 6;
        const h = L * Math.cos(angA / 2 * Math.PI / 180), w = L * Math.sin(angA / 2 * Math.PI / 180);
        const A = P(0, -h), B = P(-w, 0), C = P(w, 0), D = P(0, 0);
        return {
          params: { angA }, pts: { A, B, C, D },
          lines: [['B', 'D', 'C']],
          segs: [['A', 'B'], ['A', 'C'], ['B', 'C'], ['A', 'D']],
          marks: [{ t: 'tick', a: 'A', b: 'B', n: 1 }, { t: 'tick', a: 'A', b: 'C', n: 1 }, { t: 'right', a: 'A', v: 'D', b: 'C' }],
          target: { L: 'ABD', R: 'ACD' },
          facts: [F('∠ADB', '∠ADC', 'hyp'), F('∠ADB', '90', 'hyp'), F('∠ADC', '90', 'hyp'), F('AB', 'AC', 'hyp'), F('∠ABD', '∠ACD', 'base-angles'),
            F('∠BAD', '∠CAD', [], 'derived', 'AD が ∠A の二等分線であることは、まだ示されていません。')],
          conclusion: { kind: 'eq', a: 'BD', b: 'CD', cr: 'cong-side' },
          canon: [['eq', '∠ADB', '∠ADC', 'hyp'], ['eq', 'AB', 'AC', 'hyp'], ['eq', 'AD', 'AD', 'common-side']], cond: 'RHS',
          parts: { tri: ['ABD', 'ACD', 'ADC', 'ABC'], el: ['AB', 'AC', 'AD', 'BD', 'CD', '∠ADB', '∠ADC', '∠ABD', '∠ACD', '∠BAD', '∠CAD', '90'], reasons: ['hyp', 'common-side', 'base-angles', 'common-angle'], conds: ['RHS', 'RHA', 'SAS', 'ASA'], creasons: ['cong-side', 'cong-angle'] },
          prompt: '{AB}＝{AC} の二等辺三角形{ABC}で、頂点{A}から辺{BC}に垂線{AD}をひきます。このとき、{BD}＝{CD} となることを証明します。',
          focus: '直角がある三角形の組です。直角三角形だけに使える合同条件を思い出そう。'
        };
      }
    },
    S1: {
      family: 'sim', tags: ['parallel', 'common-angle'],
      gen(r) {
        const h = r.R(4, 5), w1 = r.R(1.5, 3.5), w2 = r.R(2, 4), t = r.R(0.38, 0.68);
        const A = P(0, 0), B = P(-w1, h), C = P(w2, h), D = lerp(A, B, t), E = lerp(A, C, t);
        return {
          params: { h, w1, w2, t }, pts: { A, B, C, D, E },
          lines: [['A', 'D', 'B'], ['A', 'E', 'C']],
          segs: [['A', 'B'], ['A', 'C'], ['B', 'C'], ['D', 'E']],
          marks: [{ t: 'par', a: 'D', b: 'E', n: 1 }, { t: 'par', a: 'B', b: 'C', n: 1 }],
          target: { L: 'ADE', R: 'ABC' },
          facts: [F('∠ADE', '∠ABC', 'corr'), F('∠AED', '∠ACB', 'corr')],
          conclusion: { kind: 'ratio', a: ['AD', 'AB'], b: ['DE', 'BC'], cr: 'sim-ratio' },
          canon: [['eq', '∠DAE', '∠BAC', 'common-angle'], ['eq', '∠ADE', '∠ABC', 'corr']], cond: 'sAA',
          parts: { tri: ['ADE', 'ABC', 'ACB', 'DBE'], el: ['∠DAE', '∠BAC', '∠ADE', '∠ABC', '∠AED', '∠ACB'], rp: ['AD:AB', 'DE:BC', 'AD:DB', 'AE:AB'], reasons: ['common-angle', 'corr', 'alt', 'vertical', 'hyp'], conds: ['sAA', 'sSSS', 'sSAS'], creasons: ['sim-ratio', 'sim-angle'] },
          prompt: '△{ABC}の辺{AB}、{AC}上にそれぞれ点{D}、{E}を、{DE}∥{BC} となるようにとります。このとき、{AD}:{AB}＝{DE}:{BC} となることを証明します。',
          focus: '{DE}∥{BC} から、等しい角が見つかります。頂点{A}の角にも注目しよう。'
        };
      }
    },
    S2: {
      family: 'sim', tags: ['parallel', 'vertical'], fixed: ['O'],
      gen(r) {
        const ta = r.R(-160, -118), tb = r.R(-62, -20), r1 = r.R(3, 4.5), r2 = r.R(3, 4.5), k = r.ranges([[0.5, 0.8], [1.3, 1.7]]);
        const O = P(0, 0), A = scale(dir(ta), r1), B = scale(dir(tb), r2), D = scale(A, -k), C = scale(B, -k);
        return {
          params: { ta, tb, r1, r2, k }, pts: { O, A, B, C, D },
          lines: [['A', 'O', 'D'], ['B', 'O', 'C']],
          segs: [['A', 'D'], ['B', 'C'], ['A', 'B'], ['D', 'C']],
          marks: [{ t: 'par', a: 'A', b: 'B', n: 1 }, { t: 'par', a: 'D', b: 'C', n: 1 }],
          target: { L: 'OAB', R: 'ODC' },
          facts: [F('∠AOB', '∠DOC', 'vertical'), F('∠OAB', '∠ODC', 'alt'), F('∠OBA', '∠OCD', 'alt')],
          conclusion: { kind: 'ratio', a: ['OA', 'OD'], b: ['AB', 'DC'], cr: 'sim-ratio' },
          canon: [['eq', '∠AOB', '∠DOC', 'vertical'], ['eq', '∠OAB', '∠ODC', 'alt']], cond: 'sAA',
          parts: { tri: ['OAB', 'ODC', 'OCD', 'OBD'], el: ['∠AOB', '∠DOC', '∠OAB', '∠ODC', '∠OBA', '∠OCD'], rp: ['OA:OD', 'AB:DC', 'OA:OC', 'OB:OD'], reasons: ['vertical', 'alt', 'corr', 'common-angle', 'hyp'], conds: ['sAA', 'sSSS', 'sSAS'], creasons: ['sim-ratio', 'sim-angle'] },
          prompt: '線分{AD}と{BC}が点{O}で交わり、{AB}∥{DC} です。このとき、{OA}:{OD}＝{AB}:{DC} となることを証明します。',
          focus: '{AB}∥{DC} と、点{O}で交わる2本の線分に注目しよう。'
        };
      }
    },
    S3: {
      family: 'sim', tags: ['circle', 'vertical'], specified: true,
      gen(r) {
        const rr = 4, a0 = r.R(0, 360), g1 = r.R(45, 120), g2 = r.R(45, 120), g3 = r.R(45, 120), g4 = 360 - g1 - g2 - g3;
        need(g4 >= 45 && g4 <= 120, 'gap');
        need(Math.abs(g1 - g3) >= 10, '等脚台形に近い');
        const at = d => scale(dir(d), rr);
        const A = at(a0), B = at(a0 + g1), C = at(a0 + g1 + g2), D = at(a0 + g1 + g2 + g3);
        const Pp = M.lineIntersect(A, C, B, D);
        return {
          params: { a0, g1, g2, g3 }, pts: { A, B, C, D, P: Pp, _O: P(0, 0) }, circles: [{ c: '_O', r: rr }],
          lines: [['A', 'P', 'C'], ['B', 'P', 'D']],
          segs: [['A', 'C'], ['B', 'D'], ['A', 'B'], ['D', 'C']], marks: [],
          target: { L: 'PAB', R: 'PDC' },
          facts: [F('∠PAB', '∠PDC', 'arc:BC'), F('∠PBA', '∠PCD', 'arc:AD'), F('∠APB', '∠DPC', 'vertical')],
          conclusion: { kind: 'ratio', a: ['PA', 'PD'], b: ['PB', 'PC'], cr: 'sim-ratio' },
          canon: [['eq', '∠PAB', '∠PDC', 'arc:BC'], ['eq', '∠APB', '∠DPC', 'vertical']], cond: 'sAA',
          parts: { tri: ['PAB', 'PDC', 'PCD', 'PBC'], el: ['∠PAB', '∠PDC', '∠PBA', '∠PCD', '∠APB', '∠DPC'], rp: ['PA:PD', 'PB:PC', 'PA:PC', 'PB:PD'], reasons: ['arc:BC', 'arc:AD', 'vertical', 'arc:AB', 'arc:CD', 'alt'], conds: ['sAA', 'sSSS', 'sSAS'], creasons: ['sim-ratio', 'sim-angle'] },
          prompt: '円周上に4点{A}、{B}、{C}、{D}がこの順にあり、線分{AC}と{BD}の交点を{P}とします。△{PAB} と △{PDC} に注目して、{PA}:{PD}＝{PB}:{PC} となることを証明します。',
          focus: '同じ弧に対する円周角と、点{P}の対頂角に注目しよう。'
        };
      }
    },
    S4: {
      family: 'sim', tags: ['circle', 'common-angle'],
      gen(r) {
        const rr = 4, ph = r.ranges([[34, 76], [104, 146]]);
        const A = P(-rr, 0), B = P(rr, 0), C = P(rr * Math.cos(ph * Math.PI / 180), -rr * Math.sin(ph * Math.PI / 180)), D = P(C.x, 0);
        return {
          params: { ph }, pts: { A, B, C, D, _O: P(0, 0) }, circles: [{ c: '_O', r: rr }],
          lines: [['A', 'D', 'B']],
          segs: [['A', 'B'], ['A', 'C'], ['C', 'B'], ['C', 'D']],
          marks: [{ t: 'right', a: 'C', v: 'D', b: 'B' }],
          target: { L: 'ABC', R: 'ACD' },
          facts: [F('∠ACB', '90', 'semicircle'), F('∠ADC', '90', 'hyp'),
            F('∠ACB', '∠ADC', [], 'split', '2つの直角は根拠がちがいます。∠ACB＝90°と∠ADC＝90°を、それぞれの根拠で1つずつ示そう。'),
            F('∠ABC', '∠ACD', 'comp90:BAC')],
          conclusion: { kind: 'ratio', a: ['AB', 'AC'], b: ['AC', 'AD'], cr: 'sim-ratio' },
          canon: [['eq', '∠ACB', '90', 'semicircle'], ['eq', '∠ADC', '90', 'hyp'], ['eq', '∠BAC', '∠CAD', 'common-angle']], cond: 'sAA',
          parts: { tri: ['ABC', 'ACD', 'ADC', 'BCD'], el: ['∠ACB', '∠ADC', '∠BAC', '∠CAD', '∠ABC', '∠ACD', '90'], rp: ['AB:AC', 'AC:AD', 'AB:AD', 'BC:AC'], reasons: ['semicircle', 'hyp', 'common-angle', 'comp90:BAC', 'vertical', 'alt'], conds: ['sAA', 'sSSS', 'sSAS'], creasons: ['sim-ratio', 'sim-angle'] },
          prompt: '線分{AB}を直径とする円の周上に点{C}をとり、点{C}から{AB}に垂線{CD}をひきます。このとき、{AB}:{AC}＝{AC}:{AD} となることを証明します。',
          focus: '直径に対する円周角と、垂線でできる直角に注目しよう。頂点{A}の角は2つの三角形で共通です。'
        };
      }
    },
    S5: {
      family: 'sim', tags: ['parallel', 'vertical'], specified: true,
      gen(r) {
        const w = r.R(4.5, 6), h = r.R(2.6, 3.4), dx = r.R(1, 2.2), t = r.ranges([[0.28, 0.42], [0.58, 0.72]]);
        const A = P(dx, 0), B = P(0, h), C = P(w, h), D = P(w + dx, 0), E = lerp(B, C, t), Fp = M.lineIntersect(A, E, D, C);
        return {
          params: { w, h, dx, t }, pts: { A, B, C, D, E, F: Fp },
          lines: [['B', 'E', 'C'], ['D', 'C', 'F'], ['A', 'E', 'F']],
          segs: [['A', 'B'], ['B', 'C'], ['D', 'F'], ['A', 'D'], ['A', 'F']], marks: [],
          target: { L: 'ABE', R: 'FCE' },
          facts: [F('∠AEB', '∠FEC', 'vertical'), F('∠BAE', '∠CFE', 'alt'), F('∠ABE', '∠FCE', 'alt')],
          conclusion: { kind: 'ratio', a: ['AB', 'FC'], b: ['BE', 'CE'], cr: 'sim-ratio' },
          canon: [['eq', '∠AEB', '∠FEC', 'vertical'], ['eq', '∠BAE', '∠CFE', 'alt']], cond: 'sAA',
          parts: { tri: ['ABE', 'FCE', 'CFE', 'ADF'], el: ['∠AEB', '∠FEC', '∠BAE', '∠CFE', '∠ABE', '∠FCE'], rp: ['AB:FC', 'BE:CE', 'AE:FC', 'AB:CE'], reasons: ['vertical', 'alt', 'corr', 'common-angle'], conds: ['sAA', 'sSSS', 'sSAS'], creasons: ['sim-ratio', 'sim-angle'] },
          prompt: '平行四辺形{ABCD}の辺{BC}上に点{E}をとり、直線{AE}と辺{DC}の延長との交点を{F}とします。△{ABE} と △{FCE} に注目して、{AB}:{FC}＝{BE}:{CE} となることを証明します。',
          focus: '平行四辺形では {AB}∥{DC} です。点{E}で交わる2本の直線にも注目しよう。'
        };
      }
    },
    S7: {
      family: 'sim', tags: ['midpoint'],
      gen(r) {
        const w = r.R(6, 8), h = r.R(4, 5.5), xa = r.ranges([[0.6, 2.4], [4.6, 6.6]]);
        const A = P(xa, 0), B = P(0, h), C = P(w, h);
        const sides = [M.dist(A, B), M.dist(B, C), M.dist(C, A)].sort((a, b) => a - b);
        need(sides[1] / sides[0] > 1.1 && sides[2] / sides[1] > 1.1, '不等辺');
        const D = mid(B, C), E = mid(C, A), Fp = mid(A, B);
        return {
          params: { w, h, xa }, pts: { A, B, C, D, E, F: Fp },
          lines: [['B', 'D', 'C'], ['C', 'E', 'A'], ['A', 'F', 'B']],
          segs: [['A', 'B'], ['B', 'C'], ['C', 'A'], ['D', 'E'], ['E', 'F'], ['F', 'D']],
          marks: [{ t: 'tick', a: 'B', b: 'D', n: 1 }, { t: 'tick', a: 'D', b: 'C', n: 1 }, { t: 'tick', a: 'C', b: 'E', n: 2 }, { t: 'tick', a: 'E', b: 'A', n: 2 }, { t: 'tick', a: 'A', b: 'F', n: 3 }, { t: 'tick', a: 'F', b: 'B', n: 3 }],
          target: { L: 'DEF', R: 'ABC' }, facts: [],
          conclusion: { kind: 'none' },
          canon: [['rf', 'EF:BC=1:2', 'midpoint'], ['rf', 'FD:CA=1:2', 'midpoint'], ['rf', 'DE:AB=1:2', 'midpoint']], cond: 'sSSS',
          ratioReasons: ['midpoint'], factTypes: ['ratio'],
          parts: { tri: ['DEF', 'ABC', 'BCA', 'AFE'], el: [], rf: ['EF:BC=1:2', 'FD:CA=1:2', 'DE:AB=1:2', 'EF:AB=1:2', 'DE:BC=1:2'], reasons: ['midpoint', 'hyp', 'corr'], conds: ['sSSS', 'sAA', 'sSAS'], creasons: [] },
          prompt: '△{ABC}の辺{BC}、{CA}、{AB}の中点を、それぞれ{D}、{E}、{F}とします。このとき、△{DEF}∽△{ABC} となることを証明します。',
          focus: '三角形の2辺の中点を結ぶ線分について、知っていることを思い出そう。'
        };
      }
    },
    S8: {
      family: 'sim', tags: ['lengths'], rotRange: 8,
      gen(r) {
        const triples = [[2, 3, 4], [3, 4, 5], [3, 5, 6], [4, 5, 6], [2, 4, 5], [3, 4, 6], [4, 6, 7], [5, 6, 8], [3, 5, 7]];
        const mults = [[1, 2], [2, 1], [2, 3], [3, 2], [3, 4], [4, 3], [1, 3]];
        const base = r.shuffle(r.pick(triples)), [m1, m2] = r.pick(mults);
        const [ab, bc, ca] = base.map(v => v * m1), [fd, de, ef] = base.map(v => v * m2);
        need(Math.max(ab, bc, ca, fd, de, ef) <= 24, '長すぎ');
        const tri = (a, b, c) => { const x = (c * c - b * b + a * a) / (2 * a); return { B: P(0, 0), C: P(a, 0), A: P(x, -Math.sqrt(c * c - x * x)) }; };
        const t1 = tri(bc, ca, ab); // B,C,A
        const t2 = tri(de, ef, fd); // D,E,F と対応
        const s1 = 6 / Math.max(ab, bc, ca), s2 = s1; // 同じ縮尺（長さの比が図でもわかる）
        const ang = r.R(-35, 35), flip = r.next() < 0.5;
        const place = p => { let q = scale(p, s2); if (flip) q = P(-q.x, q.y); return rot(q, ang); };
        const D0 = place(t2.B), E0 = place(t2.C), F0 = place(t2.A);
        const A = scale(t1.A, s1), B = scale(t1.B, s1), C = scale(t1.C, s1);
        const minX2 = Math.min(D0.x, E0.x, F0.x), maxX1 = Math.max(A.x, B.x, C.x);
        const cy1 = (A.y + B.y + C.y) / 3, cy2 = (D0.y + E0.y + F0.y) / 3;
        const off = P(maxX1 - minX2 + 1.6, cy1 - cy2);
        const D = add(D0, off), E = add(E0, off), Fp = add(F0, off);
        const lens = { AB: ab, BC: bc, CA: ca, FD: fd, DE: de, EF: ef };
        return {
          params: { base, m1, m2, ang, flip }, pts: { A, B, C, D, E, F: Fp }, lens, unitScale: s1,
          lines: [],
          segs: [['A', 'B'], ['B', 'C'], ['C', 'A'], ['D', 'E'], ['E', 'F'], ['F', 'D']],
          marks: [{ t: 'len', a: 'A', b: 'B', text: String(ab), away: 'C' }, { t: 'len', a: 'B', b: 'C', text: String(bc), away: 'A' }, { t: 'len', a: 'C', b: 'A', text: String(ca), away: 'B' },
            { t: 'len', a: 'F', b: 'D', text: String(fd), away: 'E' }, { t: 'len', a: 'D', b: 'E', text: String(de), away: 'F' }, { t: 'len', a: 'E', b: 'F', text: String(ef), away: 'D' }],
          target: { L: 'ABC', R: 'FDE' }, facts: [],
          conclusion: { kind: 'eq', a: '∠BCA', b: '∠DEF', cr: 'sim-angle' },
          canon: [['rf', `AB:FD=${ab}:${fd}`, 'hyp'], ['rf', `BC:DE=${bc}:${de}`, 'hyp'], ['rf', `CA:EF=${ca}:${ef}`, 'hyp']], cond: 'sSSS',
          ratioReasons: ['hyp'], factTypes: ['ratio'],
          parts: { tri: ['ABC', 'FDE', 'DEF', 'EFD'], el: ['∠BCA', '∠DEF', '∠EFD', '∠ABC'], rf: [`AB:FD=${ab}:${fd}`, `BC:DE=${bc}:${de}`, `CA:EF=${ca}:${ef}`, `AB:DE=${ab}:${de}`, `DE:BC=${de}:${bc}`], reasons: ['hyp', 'common-angle', 'midpoint'], conds: ['sSSS', 'sAA', 'sSAS'], creasons: ['sim-angle', 'sim-ratio'] },
          prompt: '図のように、辺の長さがわかっている △{ABC} と △{DEF} があります。このとき、∠{BCA}＝∠{DEF} となることを証明します。',
          focus: 'いちばん短い辺どうし、いちばん長い辺どうしのように、長さの順に辺を組にしてみよう。'
        };
      }
    },
    S9: {
      family: 'sim', tags: ['lengths', 'common-angle'],
      gen(r) {
        const [p, q] = r.pick([[1, 2], [2, 3], [1, 3], [3, 4], [2, 5]]);
        const m1 = r.int(1, 4), m2 = r.int(1, 4);
        need(m1 !== m2, 'AB=AC');
        const ac = q * m1, ab = q * m2, ad = p * m1, ae = p * m2;
        need(ad < ab && ae < ac && ab <= 16 && ac <= 16 && ab - ad >= 1 && ac - ae >= 1, '長さ');
        const angA = r.R(44, 72), g1 = angA * r.R(0.35, 0.65);
        const s = 7 / Math.max(ab, ac);
        const A = P(0, 0), B = scale(dir(90 + g1), ab * s), C = scale(dir(90 + g1 - angA), ac * s);
        const D = lerp(A, B, ad / ab), E = lerp(A, C, ae / ac);
        const lens = { AD: ad, AB: ab, AE: ae, AC: ac };
        return {
          params: { p, q, m1, m2, angA, g1 }, pts: { A, B, C, D, E }, lens, unitScale: s,
          lines: [['A', 'D', 'B'], ['A', 'E', 'C']],
          segs: [['A', 'B'], ['A', 'C'], ['B', 'C'], ['D', 'E']],
          marks: [{ t: 'len', a: 'A', b: 'D', text: String(ad), away: 'C' }, { t: 'len', a: 'D', b: 'B', text: String(ab - ad), away: 'C' }, { t: 'len', a: 'A', b: 'E', text: String(ae), away: 'B' }, { t: 'len', a: 'E', b: 'C', text: String(ac - ae), away: 'B' }],
          target: { L: 'ADE', R: 'ACB' }, facts: [],
          conclusion: { kind: 'eq', a: '∠ADE', b: '∠ACB', cr: 'sim-angle' },
          canon: [['rf', `AD:AC=${ad}:${ac}`, 'hyp'], ['rf', `AE:AB=${ae}:${ab}`, 'hyp'], ['eq', '∠DAE', '∠CAB', 'common-angle']], cond: 'sSAS',
          ratioReasons: ['hyp'], factTypes: ['ratio', 'eq'],
          parts: { tri: ['ADE', 'ACB', 'ABC', 'ADC'], el: ['∠DAE', '∠CAB', '∠ADE', '∠ACB', '∠AED', '∠ABC'], rf: [`AD:AC=${ad}:${ac}`, `AE:AB=${ae}:${ab}`, `AD:AB=${ad}:${ab}`, `AE:AC=${ae}:${ac}`], reasons: ['hyp', 'common-angle', 'vertical', 'corr'], conds: ['sSAS', 'sAA', 'sSSS'], creasons: ['sim-angle', 'sim-ratio'] },
          prompt: '△{ABC}の辺{AB}上に点{D}、辺{AC}上に点{E}があり、長さは図のとおりです。このとき、∠{ADE}＝∠{ACB} となることを証明します。',
          focus: '{AB}、{AC}の長さを、図の数から求めておこう。頂点{A}の角は2つの三角形で共通です。'
        };
      }
    },
    S10: {
      family: 'sim', tags: ['lengths', 'vertical'], fixed: ['O'],
      gen(r) {
        const [p, q] = r.pick([[2, 3], [3, 4], [1, 2], [2, 5], [3, 5]]);
        const m1 = r.int(1, 4), m2 = r.int(1, 4), variant = r.next() < 0.5 ? 1 : 2;
        need(m1 !== m2, 'OA=OB');
        const oa = p * m1, ob = p * m2, oc = variant === 1 ? q * m1 : q * m2, od = variant === 1 ? q * m2 : q * m1;
        need(new Set([oa, ob, oc, od]).size === 4 && Math.max(oc, od) <= 20, '長さ');
        const tu = r.R(190, 222), delta = r.R(48, 80);
        const s = 4.2 / Math.max(oa, ob, oc, od);
        const O = P(0, 0), u = dir(tu), v = dir(tu + delta);
        const A = scale(u, oa * s), C = scale(u, -oc * s), B = scale(v, ob * s), D = scale(v, -od * s);
        const R2 = variant === 1 ? 'OCD' : 'ODC';
        const big = variant === 1 ? ['OC', 'OD'] : ['OD', 'OC'];
        const lens = { OA: oa, OB: ob, OC: oc, OD: od };
        return {
          params: { p, q, m1, m2, variant, tu, delta }, pts: { O, A, B, C, D }, lens, unitScale: s,
          lines: [['A', 'O', 'C'], ['B', 'O', 'D']],
          segs: [['A', 'C'], ['B', 'D'], ['A', 'B'], ['C', 'D']],
          marks: [{ t: 'len', a: 'O', b: 'A', text: String(oa), away: 'B' }, { t: 'len', a: 'O', b: 'B', text: String(ob), away: 'A' }, { t: 'len', a: 'O', b: 'C', text: String(oc), away: 'D' }, { t: 'len', a: 'O', b: 'D', text: String(od), away: 'C' }],
          target: { L: 'OAB', R: R2 }, facts: [F('∠AOB', '∠COD', 'vertical')],
          conclusion: { kind: 'eq', a: '∠OAB', b: variant === 1 ? '∠OCD' : '∠ODC', cr: 'sim-angle' },
          canon: [['rf', `OA:${big[0]}=${oa}:${variant === 1 ? oc : od}`, 'hyp'], ['rf', `OB:${big[1]}=${ob}:${variant === 1 ? od : oc}`, 'hyp'], ['eq', '∠AOB', '∠COD', 'vertical']], cond: 'sSAS',
          ratioReasons: ['hyp'], factTypes: ['ratio', 'eq'],
          parts: {
            tri: ['OAB', R2, variant === 1 ? 'ODC' : 'OCD', 'OAD'], el: ['∠AOB', '∠COD', '∠OAB', '∠OCD', '∠OBA', '∠ODC'],
            rf: variant === 1 ? [`OA:OC=${oa}:${oc}`, `OB:OD=${ob}:${od}`, `OA:OD=${oa}:${od}`, `OB:OC=${ob}:${oc}`] : [`OA:OD=${oa}:${od}`, `OB:OC=${ob}:${oc}`, `OA:OC=${oa}:${oc}`, `OB:OD=${ob}:${od}`],
            reasons: ['hyp', 'vertical', 'alt', 'common-angle'], conds: ['sSAS', 'sAA', 'sSSS'], creasons: ['sim-angle', 'sim-ratio']
          },
          prompt: variant === 1 ? '線分{AC}と{BD}が点{O}で交わり、長さは図のとおりです。このとき、∠{OAB}＝∠{OCD} となることを証明します。' : '線分{AC}と{BD}が点{O}で交わり、長さは図のとおりです。このとき、∠{OAB}＝∠{ODC} となることを証明します。',
          focus: '点{O}で交わる2本の線分の長さの比と、点{O}の対頂角に注目しよう。'
        };
      }
    }
  };
  // G11・G12 は 2026-12-11 に数学の検証が済んだので出題に入れる（enabled を false にすると出題から外れる）
  Object.keys(TYPES).forEach(k => { TYPES[k].id = k; if (TYPES[k].enabled === undefined) TYPES[k].enabled = true; });

  const CONG_IDS = () => Object.keys(TYPES).filter(k => TYPES[k].enabled && TYPES[k].family === 'cong');
  const SIM_IDS = () => Object.keys(TYPES).filter(k => TYPES[k].enabled && TYPES[k].family === 'sim');
  const TASK1_EXCLUDE = ['G5', 'G6', 'S3', 'S5']; // 別の三角形の組でも証明できる型（課題1では使わない）

  /* ---------- 頂点名の付けかえ ---------- */
  const ALPHABETS = [null, 'PQRSTUVWX', 'DEFGHKLMN'];
  // avoid: 使わない名前の組（復習で、元の問題と同じ頂点名にしないため）
  function makeNamer(def, raw, rng, avoid) {
    const fixed = new Set(def.fixed || []);
    const roles = [];
    const seen = new Set();
    const push = c => { if (/^[A-Z]$/.test(c) && !fixed.has(c) && !seen.has(c)) { seen.add(c); roles.push(c); } };
    // 図形の名前の順（ABCD…）を保つため、役割名をアルファベット順に並べてから割り当てる
    Object.keys(raw.pts).filter(k => k[0] !== '_').sort().forEach(push);
    const choices = ALPHABETS.filter(a => (a || 'identity') !== avoid);
    const alpha = rng.pick(choices.length ? choices : ALPHABETS);
    const map = {};
    roles.forEach((role, i) => { map[role] = alpha ? alpha[i] : role; });
    fixed.forEach(f => { map[f] = f; });
    const n = role => (map[role] !== undefined ? map[role] : role);
    return { n, map, alphabet: alpha || 'identity' };
  }
  // 画面の文字の「＝」「：」は全角にそろえる（表示だけ。採点のキー・id は変えない）
  const disp = str => String(str).replace(/=/g, '＝').replace(/:/g, '：');
  const fmt = (str, n) => disp(String(str).replace(/\{([A-Z]+)\}/g, (_, s) => s.split('').map(n).join('')));

  /* ---------- パーツ ---------- */
  function parseRf(str) {
    const m = /^([A-Z]{2}):([A-Z]{2})=(\d+):(\d+)$/.exec(str);
    if (!m) throw new Error('比の書き方: ' + str);
    return { x: m[1], y: m[2], a: Number(m[3]), b: Number(m[4]) };
  }
  function elText(s, n) {
    const e = M.parseEl(s);
    if (e.kind === 'value') return e.deg + '°';
    if (e.kind === 'angle') return '∠' + n(e.a) + n(e.v) + n(e.b);
    return n(e.p) + n(e.q);
  }
  function makeParts(raw, n) {
    const parts = {};
    const add2 = p => { parts[p.id] = p; return p.id; };
    const lists = { tri: [], el: [], rf: [], rp: [], reason: [], cond: [], creason: [] };
    const tri = s => add2({ id: 't:' + s, kind: 'tri', verts: s.split(''), text: '△' + s.split('').map(n).join('') });
    const el = s => { const e = M.parseEl(s); return add2({ id: 'e:' + s, kind: e.kind === 'value' ? 'value' : e.kind, src: s, text: elText(s, n) }); };
    const rf = s => {
      const v = parseRf(s), [rp, rq] = M.reduce(v.a, v.b);
      const head = n(v.x[0]) + n(v.x[1]) + ':' + n(v.y[0]) + n(v.y[1]);
      const text = disp((rp === v.a && rq === v.b) ? `${head}=${v.a}:${v.b}` : `${head}=${v.a}:${v.b}=${rp}:${rq}`);
      return add2({ id: 'rf:' + s, kind: 'rf', x: v.x, y: v.y, a: v.a, b: v.b, p: rp, q: rq, text });
    };
    const rpf = s => { const [x, y] = s.split(':'); return add2({ id: 'rp:' + s, kind: 'rp', x, y, text: disp(n(x[0]) + n(x[1]) + ':' + n(y[0]) + n(y[1])) }); };
    (raw.parts.tri || []).forEach(s => lists.tri.push(tri(s)));
    (raw.parts.el || []).forEach(s => lists.el.push(el(s)));
    (raw.parts.rf || []).forEach(s => lists.rf.push(rf(s)));
    (raw.parts.rp || []).forEach(s => lists.rp.push(rpf(s)));
    (raw.parts.reasons || []).forEach(rid => lists.reason.push(add2({ id: 'r:' + rid, kind: 'reason', rid, text: M.reasonText(rid, n) })));
    (raw.parts.conds || []).forEach(cid => lists.cond.push(add2({ id: 'c:' + cid, kind: 'cond', cid, text: M.CONDITIONS[cid].text })));
    (raw.parts.creasons || []).forEach(cr => lists.creason.push(add2({ id: 'cr:' + cr, kind: 'creason', crid: cr, text: M.CREASONS[cr].text })));
    // 共通な辺（OM＝OM など）・結論に使う要素が、パーツに無ければ足す
    raw.canon.forEach(c => { if (c[0] === 'eq') [c[1], c[2]].forEach(s => { if (!parts['e:' + s]) lists.el.push(el(s)); }); });
    if (raw.conclusion.kind === 'eq') [raw.conclusion.a, raw.conclusion.b].forEach(s => { if (!parts['e:' + s]) lists.el.push(el(s)); });
    return { parts, lists };
  }

  /* ---------- 図の全体の向きを変える（長さ・角は変わらない） ---------- */
  function transformPts(pts, deg, flip) {
    const out = {};
    for (const k of Object.keys(pts)) { let p = pts[k]; if (flip) p = P(-p.x, p.y); out[k] = rot(p, deg); }
    return out;
  }

  /* ---------- 事実の一覧（判定の正本） ---------- */
  function buildModel(raw, pts) {
    const lines = raw.lines.map(l => l.slice());
    for (const [a, b] of raw.segs) if (!lines.some(l => l.indexOf(a) >= 0 && l.indexOf(b) >= 0)) lines.push([a, b]);
    return { pts, lines, segs: raw.segs, circles: (raw.circles || []).map(c => ({ c: c.c, r: c.r })), marks: raw.marks || [], labels: Object.keys(pts).filter(k => k[0] !== '_') };
  }
  function buildFacts(raw, model) {
    const facts = [];
    const pairKey = (k1, k2) => [k1, k2].sort().join('|');
    const index = new Map();
    const push = (a, b, reasons, role, msg) => {
      const ka = M.elKey(model, a), kb = M.elKey(model, b), pk = pairKey(ka, kb);
      if (ka === kb || index.has(pk)) return;
      const f = { a, b, ka, kb, reasons, role, msg: msg || '' };
      index.set(pk, f); facts.push(f);
    };
    if (raw.conclusion.kind === 'eq') push(raw.conclusion.a, raw.conclusion.b, [], 'conclusion', '');
    for (const f of raw.facts) push(f.a, f.b, f.reasons, f.role, f.msg);
    // 合同・相似の結果として成り立つ対応する辺・角（結論を使わないと示せないので「先取り」）
    const L = raw.target.L.split(''), R = raw.target.R.split('');
    for (let i = 0; i < 3; i++) {
      const j = (i + 1) % 3, k = (i + 2) % 3;
      push('∠' + L[j] + L[i] + L[k], '∠' + R[j] + R[i] + R[k], [], 'derived', '');
      if (raw.family === 'cong') push(L[i] + L[j], R[i] + R[j], [], 'derived', '');
    }
    return { facts, index, pairKey };
  }

  /* ---------- 検算（成り立たない・まぎらわしい図は作り直す） ---------- */
  function validate(raw, model, facts, partsInfo) {
    const pts = model.pts;
    for (const k of Object.keys(pts)) need(Number.isFinite(pts[k].x) && Number.isFinite(pts[k].y), '座標が数でない');
    // 事実は数値でも正しい
    for (const f of facts.facts) need(M.numericEqual(model, f.a, f.b), `事実が成り立たない ${f.a}=${f.b}`);
    // パーツの辺・角どうしで、たまたま等しいもの（事実の一覧に無いもの）を作らない。違うものは見た目でも違う
    const els = partsInfo.lists.el.map(id => partsInfo.parts[id].src).concat(raw.conclusion.kind === 'eq' ? [raw.conclusion.a, raw.conclusion.b] : []);
    for (let i = 0; i < els.length; i++) {
      const mi = M.measure(model, els[i]);
      if (mi.dim === 'deg' && M.parseEl(els[i]).kind === 'angle') need(mi.val > 8 && mi.val < 172, '角がつぶれている ' + els[i]);
      for (let j = i + 1; j < els.length; j++) {
        const mj = M.measure(model, els[j]);
        if (mi.dim !== mj.dim) continue;
        const ki = M.elKey(model, els[i]), kj = M.elKey(model, els[j]);
        if (ki === kj) continue;
        const eq = M.relEq(mi.val, mj.val);
        if (eq) need(facts.index.has(facts.pairKey(ki, kj)), `たまたま等しい ${els[i]}=${els[j]}`);
        else if (mi.dim === 'len') need(Math.abs(mi.val - mj.val) / Math.max(mi.val, mj.val) > 0.04, `長さが近すぎる ${els[i]},${els[j]}`);
        else need(Math.abs(mi.val - mj.val) > 3, `角が近すぎる ${els[i]},${els[j]}`);
      }
    }
    // 比のカード: 証明に使うものは数値でも正しい
    for (const c of raw.canon) if (c[0] === 'rf') { const v = parseRf(c[1]); need(M.relEq(M.dist(pts[v.x[0]], pts[v.x[1]]) / M.dist(pts[v.y[0]], pts[v.y[1]]), v.a / v.b), '比が合わない ' + c[1]); }
    // 正しくない比のダミーは数値でも正しくない（中点連結定理の型）
    for (const id of partsInfo.lists.rf) {
      const pr = partsInfo.parts[id], val = M.dist(pts[pr.x[0]], pts[pr.x[1]]) / M.dist(pts[pr.y[0]], pts[pr.y[1]]);
      pr.trueNumeric = M.relEq(val, pr.a / pr.b);
      if (!pr.trueNumeric) need(Math.abs(val - pr.a / pr.b) / (pr.a / pr.b) > 0.05, '比が近すぎる ' + id);
    }
    // 三角形の角は小さすぎない
    for (const T of [raw.target.L, raw.target.R]) {
      const [a, b, c] = T.split('');
      for (const [x, v, y] of [[b, a, c], [a, b, c], [a, c, b]]) need(M.angleDeg(pts[x], pts[v], pts[y]) > 14, '細すぎる三角形');
    }
    // 点どうしは離す（図の大きさの 7% 以上）
    const labels = model.labels;
    const xs = labels.map(k => pts[k].x), ys = labels.map(k => pts[k].y);
    const diag = Math.hypot(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
    for (let i = 0; i < labels.length; i++) for (let j = i + 1; j < labels.length; j++) need(M.dist(pts[labels[i]], pts[labels[j]]) > diag * 0.07, '点が近すぎる');
    // 三角形のダミーに、正しい別の頂点順の組が混ざらない
    const target = triMap(raw.target.L, raw.target.R);
    const tris = partsInfo.lists.tri.map(id => partsInfo.parts[id].verts.join(''));
    for (const x of tris) for (const y of tris) {
      if (x === y) continue;
      const okPair = (x === raw.target.L && y === raw.target.R) || (x === raw.target.R && y === raw.target.L);
      if (!okPair) need(!sameCorrespondence(x, y, target), 'ダミーの三角形が正しい別の組になる ' + x + y);
    }
    for (const x of tris) { const [a, b, c] = x.split(''); need(M.angleDeg(pts[b], pts[a], pts[c]) > 5 && M.angleDeg(pts[a], pts[b], pts[c]) > 5 && M.angleDeg(pts[a], pts[c], pts[b]) > 5, '三角形になっていない ' + x); }
  }
  function triMap(L, R) { const m = {}; for (let i = 0; i < 3; i++) m[L[i]] = R[i]; return { L, R, m }; }
  // x と y の組が、正しい対応（左右どちら向きでも）を表すか
  function sameCorrespondence(x, y, target) {
    const setL = [...target.L].sort().join(''), setR = [...target.R].sort().join('');
    const sx = [...x].sort().join(''), sy = [...y].sort().join('');
    let m;
    if (sx === setL && sy === setR) m = target.m;
    else if (sx === setR && sy === setL) { m = {}; for (const k of Object.keys(target.m)) m[target.m[k]] = k; }
    else return false;
    for (let i = 0; i < 3; i++) if (m[x[i]] !== y[i]) return false;
    return true;
  }

  /* ---------- 正しい証明（盤面の形）と完成した証明 ---------- */
  function canonicalCards(raw) {
    const cards = [{ type: 'hat', slots: { t1: 't:' + raw.target.L, t2: 't:' + raw.target.R } }];
    for (const c of raw.canon) {
      if (c[0] === 'eq') cards.push({ type: 'eq', slots: { reason: 'r:' + c[3], l: 'e:' + c[1], r: 'e:' + c[2] } });
      else cards.push({ type: 'ratio', slots: { reason: 'r:' + c[2], rf: 'rf:' + c[1] } });
    }
    cards.push({ type: 'cond', slots: { cond: 'c:' + raw.cond, t1: 't:' + raw.target.L, t2: 't:' + raw.target.R } });
    const cc = raw.conclusion;
    if (cc.kind === 'eq') cards.push({ type: 'concl', slots: { creason: 'cr:' + cc.cr, l: 'e:' + cc.a, r: 'e:' + cc.b } });
    if (cc.kind === 'ratio') cards.push({ type: 'concl', slots: { creason: 'cr:' + cc.cr, l: 'rp:' + cc.a.join(':'), r: 'rp:' + cc.b.join(':') } });
    return cards;
  }

  const SLOT_DEFS = {
    hat: ['t1', 't2'], eq: ['reason', 'l', 'r'], ratio: ['reason', 'rf'], cond: ['cond', 't1', 't2'], concl: ['creason', 'l', 'r']
  };
  // 穴埋めの分類: 「等式と対応」は構造（得点①）、「根拠と条件」「結論」は得点②
  function slotCategory(type, slot) {
    if (type === 'concl') return 'conclusion';
    if (slot === 'reason' || slot === 'cond') return 'reason';
    return 'structure';
  }

  const TASKS = {
    1: { kind: 'select', label: '三角形と条件を選ぶ' },
    2: { kind: 'connect', label: '等式と根拠をつなぐ' },
    3: { kind: 'fill', label: '穴埋め' },
    4: { kind: 'full', label: '全文（合同）' },
    5: { kind: 'full', label: '全文（相似）' }
  };
  const INSTRUCTIONS = {
    select: '「はじめ」のカードと条件のカードの空いているところに、三角形と条件を入れよう。',
    connect: 'カードを足して証明を完成させよう。空いている根拠も入れよう。',
    fill: '空いているところにパーツを入れて、証明を完成させよう。',
    full: '「はじめ」のカードから結論まで、カードを組み立てて証明しよう。'
  };

  // 全課題・全型で問題文の最初に出す決まり（2026-12-12 決定）
  const RULE_TEXT = 'きまり：等式・比や ≡・∽ の式では、「はじめ」で左に書いた三角形の辺・角を左に書こう。';

  function cloneCards(cards) { return cards.map(c => ({ type: c.type, slots: { ...c.slots }, fixed: !!c.fixed, fixedSlots: (c.fixedSlots || []).slice() })); }

  function buildTask(task, raw, canon, partsInfo, rng) {
    const kind = TASKS[task].kind;
    const L = partsInfo.lists;
    const factTypes = raw.factTypes || ['eq'];
    const hasConcl = raw.conclusion.kind !== 'none';
    let cards, tbCards = [], tbParts = [];
    if (kind === 'select') {
      cards = canon.map(c => {
        if (c.type === 'hat') return { type: 'hat', slots: { t1: null, t2: null }, fixed: true, fixedSlots: [] };
        if (c.type === 'cond') return { type: 'cond', slots: { cond: null, t1: null, t2: null }, fixed: true, fixedSlots: [] };
        return { ...c, fixed: true, fixedSlots: Object.keys(c.slots) };
      });
      tbParts = L.tri.concat(L.cond);
    } else if (kind === 'connect') {
      const firstFact = canon.find(c => c.type === 'eq' || c.type === 'ratio');
      cards = [{ ...canon[0], fixed: true, fixedSlots: ['t1', 't2'] }];
      const ff = { type: firstFact.type, slots: { ...firstFact.slots, reason: null }, fixed: true, fixedSlots: Object.keys(firstFact.slots).filter(s => s !== 'reason') };
      cards.push(ff);
      tbCards = factTypes.concat(['cond']).concat(hasConcl ? ['concl'] : []);
      tbParts = [].concat(L.tri, L.el, L.rf, L.rp, L.reason, L.cond, hasConcl ? L.creason : []);
    } else if (kind === 'fill') {
      cards = cloneCards(canon).map(c => ({ ...c, fixed: true, fixedSlots: Object.keys(c.slots) }));
      const cand = { structure: [], reason: [], conclusion: [] };
      cards.forEach((c, ci) => SLOT_DEFS[c.type].forEach(s => {
        // 「はじめ」の三角形を両方空けると、条件のカードに答えが残るので片方だけ。共通な辺（AC＝AC）は空けない
        if (c.type === 'eq' && c.slots.l === c.slots.r && s !== 'reason') return;
        cand[slotCategory(c.type, s)].push([ci, s]);
      }));
      const chosen = [];
      const usedCards = new Set();
      const take = list => {
        const opts = rng.shuffle(list).filter(([ci]) => !usedCards.has(ci));
        if (!opts.length) return;
        chosen.push(opts[0]); usedCards.add(opts[0][0]);
      };
      take(cand.structure); take(cand.reason);
      const extra = rng.int(0, 2);
      const pool = [cand.conclusion, cand.reason, cand.structure];
      for (let i = 0; i < extra; i++) take(i === 0 && cand.conclusion.length ? cand.conclusion : pool[rng.int(0, 2)]);
      const kinds = new Set();
      for (const [ci, s] of chosen) {
        const card = cards[ci];
        kinds.add(partsInfo.parts[card.slots[s]].kind);
        card.slots[s] = null;
        card.fixedSlots = card.fixedSlots.filter(x => x !== s);
      }
      const byKind = { tri: L.tri, side: L.el, angle: L.el, value: L.el, rf: L.rf, rp: L.rp, reason: L.reason, cond: L.cond, creason: L.creason };
      const set = new Set();
      kinds.forEach(k => byKind[k].forEach(id => set.add(id)));
      tbParts = [...set];
    } else {
      cards = [];
      tbCards = ['hat'].concat(factTypes, ['cond'], hasConcl ? ['concl'] : []);
      tbParts = [].concat(L.tri, L.el, L.rf, L.rp, L.reason, L.cond, hasConcl ? L.creason : []);
    }
    // 結論の比のパーツは、結論のカードがある課題だけ
    if (kind !== 'fill' && raw.conclusion.kind !== 'ratio') tbParts = tbParts.filter(id => !id.startsWith('rp:'));
    // 同じ種類の中だけで並べかえる（正解がいつも先頭に来ないように）
    const groups = {};
    tbParts.forEach(id => { const k = groupOf(partsInfo.parts[id].kind); (groups[k] = groups[k] || []).push(id); });
    const ordered = [];
    for (const g of GROUP_ORDER) if (groups[g]) ordered.push(...rng.shuffle(groups[g]));
    return { kind, board: { cards }, toolbox: { cards: tbCards, parts: ordered } };
  }
  const GROUP_ORDER = ['tri', 'el', 'rf', 'rp', 'reason', 'cond', 'creason'];
  function groupOf(kind) { return ({ side: 'el', angle: 'el', value: 'el' })[kind] || kind; }

  /* ---------- ヒント ---------- */
  function hintsFor(raw, n, partsInfo, cards) {
    const T = s => '△' + s.split('').map(n).join('');
    const tl = T(raw.target.L), tr = T(raw.target.R);
    const h1 = `${fmt(raw.focus, n)}<br>${tl} と ${tr} に注目しよう。`;
    const facts = cards.filter(c => c.type === 'eq' || c.type === 'ratio');
    const items = facts.map(c => {
      if (c.type === 'eq') return `<li>${partsInfo.parts[c.slots.l].text}＝${partsInfo.parts[c.slots.r].text}（${partsInfo.parts[c.slots.reason].text.replace(/(から|より)$/, '')}）</li>`;
      return `<li>${partsInfo.parts[c.slots.rf].text}（${partsInfo.parts[c.slots.reason].text.replace(/(から|より)$/, '')}）</li>`;
    }).join('');
    const h2 = `使う事実と根拠はこれです。<ul class="hint-list">${items}</ul>どの条件にあてはまるかは、自分で考えよう。`;
    const hl1 = [{ t: 'tri', v: raw.target.L, c: 'a' }, { t: 'tri', v: raw.target.R, c: 'b' }];
    const hl2 = hl1.concat(highlightOfFacts(raw, facts, partsInfo));
    const hl3 = hl2.concat(highlightOfConclusion(raw));
    return { hints: [h1, h2, null], highlights: [hl1, hl2, hl3] };
  }
  function elHighlight(s) {
    const e = M.parseEl(s);
    if (e.kind === 'side') return [{ t: 'seg', a: e.p, b: e.q }];
    if (e.kind === 'angle') return [{ t: 'ang', a: e.a, v: e.v, b: e.b }];
    return [];
  }
  function highlightOfFacts(raw, facts, partsInfo) {
    const out = [];
    for (const c of facts) {
      if (c.type === 'eq') { out.push(...elHighlight(partsInfo.parts[c.slots.l].src), ...elHighlight(partsInfo.parts[c.slots.r].src)); }
      else { const p = partsInfo.parts[c.slots.rf]; out.push({ t: 'seg', a: p.x[0], b: p.x[1] }, { t: 'seg', a: p.y[0], b: p.y[1] }); }
    }
    return out;
  }
  function highlightOfConclusion(raw) {
    const c = raw.conclusion;
    if (c.kind === 'eq') return elHighlight(c.a).concat(elHighlight(c.b));
    if (c.kind === 'ratio') return [c.a, c.b].flatMap(pair => pair.map(s => ({ t: 'seg', a: s[0], b: s[1] })));
    return [];
  }

  /* ---------- 完成した証明（文章） ---------- */
  const CIRCLED = ['①', '②', '③', '④', '⑤', '⑥', '⑦', '⑧'];
  function proofLines(problem, cards) {
    const parts = problem.parts, rel = problem.relation;
    const t = id => (id && parts[id] ? parts[id].text : '□');
    const lines = [];
    let k = 0;
    const nums = [];
    for (const c of cards) {
      const s = c.slots;
      if (c.type === 'hat') lines.push(`${t(s.t1)} と ${t(s.t2)} において、`);
      else if (c.type === 'eq') { lines.push(`${t(s.reason)}、${t(s.l)}＝${t(s.r)} …${CIRCLED[k] || ''}`); nums.push(CIRCLED[k] || ''); k++; }
      else if (c.type === 'ratio') { lines.push(`${t(s.reason)}、${t(s.rf)} …${CIRCLED[k] || ''}`); nums.push(CIRCLED[k] || ''); k++; }
      else if (c.type === 'cond') { lines.push(`${nums.length ? nums.join('、') + 'より、' : ''}${t(s.cond)}、`); lines.push(`${t(s.t1)} ${rel} ${t(s.t2)}`); }
      else if (c.type === 'concl') lines.push(`${t(s.creason)}、${t(s.l)}＝${t(s.r)}`);
    }
    return lines;
  }

  /* ---------- 1問を作る ---------- */
  function buildProblem(templateId, task, questionSeed, extra) {
    const def = TYPES[templateId];
    const rng = makeRng(questionSeed);
    const raw = def.gen(rng);
    raw.family = def.family;
    const rr = def.rotRange !== undefined ? def.rotRange : 20;
    const deg = rng.R(-rr, rr), flip = rng.next() < 0.5;
    const pts = transformPts(raw.pts, deg, flip);
    const namer = makeNamer(def, raw, rng, extra && extra.avoidAlphabet);
    const n = namer.n;
    const model = buildModel(raw, pts);
    const facts = buildFacts(raw, model);
    const partsInfo = makeParts(raw, n);
    validate(raw, model, facts, partsInfo);
    const canon = canonicalCards(raw);
    const taskInfo = buildTask(task, raw, canon, partsInfo, rng);
    const params = { ...raw.params, deg, flip, alphabet: namer.alphabet };
    const problem = {
      courseId: COURSE_ID, templateId, family: def.family, relation: def.family === 'cong' ? '≡' : '∽',
      task, taskKind: taskInfo.kind, taskLabel: TASKS[task].label,
      questionSeed: questionSeed >>> 0, templateSeed: extra ? extra.templateSeed : null, retryIndex: extra ? extra.retryIndex : 0,
      params, names: namer.map,
      model, lens: raw.lens || null,
      target: { L: raw.target.L.split(''), R: raw.target.R.split('') },
      facts: facts.facts, conclusion: raw.conclusion, ratioReasons: raw.ratioReasons || [],
      parts: partsInfo.parts, partLists: partsInfo.lists,
      canon, board: taskInfo.board, toolbox: taskInfo.toolbox,
      prompt: fmt(raw.prompt, n), instruction: INSTRUCTIONS[taskInfo.kind].replace('三角形と条件', def.family === 'cong' ? '三角形と合同条件' : '三角形と相似条件'),
      rule: RULE_TEXT,
      specified: !!def.specified
    };
    const h = hintsFor(raw, n, partsInfo, canon);
    problem.proof = proofLines(problem, canon);
    problem.hints = [h.hints[0], h.hints[1], '完成した証明です。<div class="proof-text">' + problem.proof.map(l => `<div>${l}</div>`).join('') + '</div>'];
    problem.hintHighlights = h.highlights;
    problem.desc = problem.prompt;
    // 図の文字（頂点名・長さ）が重ならずに置けない図は作り直す
    const Rn = root.ProofRenderer || (typeof require === 'function' ? require('./domain-renderer.js') : null);
    if (Rn) {
      const lay = Rn.layout(problem);
      need(lay.ptLabels.concat(lay.lenLabels).every(l => !l.box.bad), '文字の置き場所がない');
    }
    problem.fingerprint = fnv1a([canonicalJSON({ courseId: COURSE_ID, templateId, questionSeed: questionSeed >>> 0, generatedParams: params, task })]).toString(16);
    return problem;
  }

  // opts.avoidAlphabet: 使わない頂点名の組（復習用）
  function generate(templateId, task, templateSeed, opts) {
    const avoidAlphabet = opts && opts.avoidAlphabet;
    for (let retry = 0; retry < MAX_RETRY; retry++) {
      const qs = fnv1a([templateSeed >>> 0, templateId, retry]);
      try { return buildProblem(templateId, task, qs, { templateSeed, retryIndex: retry, avoidAlphabet }); }
      catch (e) { if (!(e instanceof Reject)) throw e; }
    }
    // 50回で成り立たなければ、検証済みの予備の seed で作る（tests で成り立つことを確かめている）
    if (avoidAlphabet) { try { return buildProblem(templateId, task, fallbackSeed(templateId), { templateSeed, retryIndex: -1, avoidAlphabet }); } catch (e) { if (!(e instanceof Reject)) throw e; } }
    return buildProblem(templateId, task, fallbackSeed(templateId), { templateSeed, retryIndex: -1 });
  }
  function fallbackSeed(templateId) {
    for (let k = 0; k < 1000; k++) {
      const s = fnv1a(['fallback', templateId, k]);
      try { buildProblem(templateId, 4, s); return s; } catch (e) { if (!(e instanceof Reject)) throw e; }
    }
    throw new Error('予備の seed が見つからない: ' + templateId);
  }

  /* ---------- 出題計画（1セット5課題） ---------- */
  function planSet(sessionSeed) {
    const rng = makeRng(fnv1a([sessionSeed >>> 0, 'plan', COURSE_ID]));
    const cong = CONG_IDS(), sim = SIM_IDS();
    const task1 = cong.concat(sim).filter(id => TASK1_EXCLUDE.indexOf(id) < 0);
    const all = cong.concat(sim);
    const ratioSim = sim.filter(id => ['S1', 'S2', 'S3', 'S4', 'S5'].indexOf(id) >= 0);
    let best = null;
    for (let tries = 0; tries < 400; tries++) {
      const t1 = rng.pick(task1), t2 = rng.pick(all), t3 = rng.pick(all), t4 = rng.pick(cong), t5 = rng.pick(ratioSim.length ? ratioSim : sim);
      const ids = [t1, t2, t3, t4, t5];
      if (new Set(ids).size < 5) continue;
      const first3 = [t1, t2, t3].map(id => TYPES[id].family);
      if (first3.indexOf('cong') < 0 || first3.indexOf('sim') < 0) continue;
      const groups = ids.map(id => TYPES[id].group).filter(Boolean);
      if (new Set(groups).size < groups.length) continue;
      const tagCount = {};
      ids.forEach(id => TYPES[id].tags.forEach(tg => { tagCount[tg] = (tagCount[tg] || 0) + 1; }));
      if (['parallel', 'vertical', 'circle', 'common-angle', 'lengths'].some(tg => (tagCount[tg] || 0) > 2)) continue;
      best = ids; break;
    }
    if (!best) best = ['G1', 'S2', 'G8', 'G4', 'S4']; // 予備（条件をすべて満たす組）
    return best.map((templateId, i) => ({ task: i + 1, templateId }));
  }

  // mode: 'normal' | 'review'。review のときは slots（[{task, templateId, avoidAlphabet}]）を同じ形・同じ型で、
  // 元の問題とは別の頂点名の組で作り直す
  function makeSession(sessionSeed, mode, slots) {
    const plan = mode === 'review' && slots && slots.length ? slots : planSet(sessionSeed);
    return plan.map((s, i) => {
      const templateSeed = fnv1a([sessionSeed >>> 0, mode || 'normal', i, COURSE_ID]);
      return generate(s.templateId, s.task, templateSeed, { avoidAlphabet: s.avoidAlphabet });
    });
  }

  const api = {
    COURSE_ID, SCHEMA_VERSION, RNG_VERSION, TYPES, TASKS, SLOT_DEFS, TASK1_EXCLUDE, RULE_TEXT,
    mulberry32, fnv1a, canonicalJSON, makeRng, Reject,
    buildProblem, generate, disp, fallbackSeed, planSet, makeSession, proofLines, sameCorrespondence, triMap, slotCategory, cloneCards
  };
  root.ProofQuestions = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
