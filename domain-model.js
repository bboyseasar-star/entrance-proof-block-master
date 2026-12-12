/*
 * domain-model.js — 点・辺・角の正規化、対応表、事実、根拠、条件の定義（DOM を使わない）
 *
 * - 辺のキー: 's:' + 2点を並べかえたもの（AB と BA は同じ）。
 * - 角のキー: 頂点＋2本の「半直線」。同じ直線上・同じ向きの点は同じ半直線なので、
 *   ∠OAE と ∠CAB（O が AC 上、E が AB 上）は同じキーになる。∠ABC と ∠CBA も同じ。
 * - 値のキー: 'v:90' など。
 * - 図の座標（モデル座標）から長さ・角の大きさを計算して、事実が数値として正しいかも調べる。
 */
(function (root) {
  'use strict';

  const REL_TOL = 1e-6;

  /* ---------- 根拠・条件・結論の根拠の言い方 ---------- */
  const REASONS = {
    'hyp': '仮定より',
    'common-side': '共通な辺だから',
    'common-angle': '共通な角だから',
    'vertical': '対頂角は等しいから',
    'alt': '平行線の錯角は等しいから',
    'corr': '平行線の同位角は等しいから',
    'semicircle': '半円の弧に対する円周角は90°だから',
    'base-angles': '二等辺三角形の2つの底角は等しいから',
    'eq-tri-side': '正三角形の3つの辺は等しいから',
    'eq-tri-angle': '正三角形の3つの角はすべて60°だから',
    'sq-side': '正方形の4つの辺は等しいから',
    'sq-angle': '正方形の4つの角はすべて直角だから',
    'pg-side': '平行四辺形の2組の対辺はそれぞれ等しいから',
    'pg-diag': '平行四辺形の対角線はそれぞれの中点で交わるから',
    'radius': '円の半径は等しいから',
    'midpoint': '中点連結定理より'
  };
  // 文字を含む根拠: 'arc:BC'・'sum60:DCE'・'comp90:BAC'（文字は役割名。表示のときに名前へ置きかえる）
  function reasonText(rid, n) {
    const name = n || (x => x);
    const [head, arg] = String(rid).split(':');
    if (head === 'arc') return `弧${name(arg[0])}${name(arg[1])}に対する円周角は等しいから`;
    if (head === 'sum60') return `60°に共通な角∠${arg.split('').map(name).join('')}を加えた角だから`;
    if (head === 'comp90') return `どちらも90°から∠${arg.split('').map(name).join('')}をひいた角だから`;
    return REASONS[rid] || '（根拠）';
  }

  const CONDITIONS = {
    'SSS': { family: 'cong', text: '3組の辺がそれぞれ等しいから' },
    'SAS': { family: 'cong', text: '2組の辺とその間の角がそれぞれ等しいから' },
    'ASA': { family: 'cong', text: '1組の辺とその両端の角がそれぞれ等しいから' },
    'RHA': { family: 'cong', text: '直角三角形の斜辺と1つの鋭角がそれぞれ等しいから' },
    'RHS': { family: 'cong', text: '直角三角形の斜辺と他の1辺がそれぞれ等しいから' },
    'sSSS': { family: 'sim', text: '3組の辺の比がすべて等しいから' },
    'sSAS': { family: 'sim', text: '2組の辺の比とその間の角がそれぞれ等しいから' },
    'sAA': { family: 'sim', text: '2組の角がそれぞれ等しいから' }
  };

  const CREASONS = {
    'cong-side': { family: 'cong', target: 'side', text: '合同な図形では、対応する辺はそれぞれ等しいから' },
    'cong-angle': { family: 'cong', target: 'angle', text: '合同な図形では、対応する角はそれぞれ等しいから' },
    'sim-ratio': { family: 'sim', target: 'ratio', text: '相似な図形では、対応する辺の比はすべて等しいから' },
    'sim-angle': { family: 'sim', target: 'angle', text: '相似な図形では、対応する角はそれぞれ等しいから' }
  };

  /* ---------- 幾何の小物 ---------- */
  const dist = (p, q) => Math.hypot(p.x - q.x, p.y - q.y);
  function angleDeg(A, V, B) {
    const a1 = Math.atan2(A.y - V.y, A.x - V.x), a2 = Math.atan2(B.y - V.y, B.x - V.x);
    let d = Math.abs(a1 - a2) * 180 / Math.PI;
    if (d > 180) d = 360 - d;
    return d;
  }
  function lineIntersect(p1, p2, p3, p4) {
    const d = (p1.x - p2.x) * (p3.y - p4.y) - (p1.y - p2.y) * (p3.x - p4.x);
    if (Math.abs(d) < 1e-12) return null;
    const t = ((p1.x - p3.x) * (p3.y - p4.y) - (p1.y - p3.y) * (p3.x - p4.x)) / d;
    return { x: p1.x + t * (p2.x - p1.x), y: p1.y + t * (p2.y - p1.y) };
  }
  function relEq(a, b) { return Math.abs(a - b) <= REL_TOL * Math.max(1, Math.abs(a), Math.abs(b)); }

  /* ---------- 要素（辺・角・値）の読み取り ---------- */
  // 要素の書き方（役割名で）: 'AB'（辺）、'∠ABC'（角）、'90'（値・度）
  function parseEl(s) {
    const str = String(s);
    if (str[0] === '∠') return { kind: 'angle', a: str[1], v: str[2], b: str[3] };
    if (/^\d+$/.test(str)) return { kind: 'value', deg: Number(str) };
    return { kind: 'side', p: str[0], q: str[1] };
  }
  const sideKey = (p, q) => 's:' + [p, q].sort().join('');

  // V から P へ向かう半直線の名前。同じ直線上・同じ向きの点は同じ名前になる
  function rayId(model, V, P) {
    for (let i = 0; i < model.lines.length; i++) {
      const ln = model.lines[i];
      if (ln.indexOf(V) < 0 || ln.indexOf(P) < 0) continue;
      const a = model.pts[ln[0]], b = model.pts[ln[ln.length - 1]];
      const v = model.pts[V], p = model.pts[P];
      const s = (p.x - v.x) * (b.x - a.x) + (p.y - v.y) * (b.y - a.y);
      return 'L' + i + (s > 0 ? '+' : '-');
    }
    return 'P' + P;
  }
  function angleKey(model, A, V, B) {
    const r = [rayId(model, V, A), rayId(model, V, B)].sort();
    return 'a:' + V + ':' + r.join(',');
  }
  function elKey(model, s) {
    const e = parseEl(s);
    if (e.kind === 'side') return sideKey(e.p, e.q);
    if (e.kind === 'angle') return angleKey(model, e.a, e.v, e.b);
    return 'v:' + e.deg;
  }
  // 大きさ: 辺は長さ、角と値は度
  function measure(model, s) {
    const e = parseEl(s), P = model.pts;
    if (e.kind === 'side') return { dim: 'len', val: dist(P[e.p], P[e.q]) };
    if (e.kind === 'angle') return { dim: 'deg', val: angleDeg(P[e.a], P[e.v], P[e.b]) };
    return { dim: 'deg', val: e.deg };
  }
  function numericEqual(model, s1, s2) {
    const m1 = measure(model, s1), m2 = measure(model, s2);
    return m1.dim === m2.dim && relEq(m1.val, m2.val);
  }

  // 三角形（役割名3つ）の辺・角のキー。i 番目の角は頂点 X[i] の角、辺 [i,j] は X[i]X[j]
  function triElems(model, X) {
    return {
      side: (i, j) => sideKey(X[i], X[j]),
      angle: i => angleKey(model, X[(i + 1) % 3], X[i], X[(i + 2) % 3]),
      all() {
        const s = [this.side(0, 1), this.side(1, 2), this.side(0, 2)];
        const a = [this.angle(0), this.angle(1), this.angle(2)];
        return new Set(s.concat(a));
      }
    };
  }

  /* ---------- 同じものの仲間分け（等式の推移を扱う） ---------- */
  class UnionFind {
    constructor() { this.p = new Map(); }
    find(x) {
      if (!this.p.has(x)) this.p.set(x, x);
      let r = x;
      while (this.p.get(r) !== r) r = this.p.get(r);
      let c = x;
      while (this.p.get(c) !== r) { const nx = this.p.get(c); this.p.set(c, r); c = nx; }
      return r;
    }
    union(a, b) { const ra = this.find(a), rb = this.find(b); if (ra !== rb) this.p.set(ra, rb); }
    same(a, b) { return a === b || this.find(a) === this.find(b); }
  }

  /* ---------- 比 ---------- */
  function gcd(a, b) { a = Math.abs(a); b = Math.abs(b); while (b) [a, b] = [b, a % b]; return a || 1; }
  function reduce(p, q) { const g = gcd(p, q); return [p / g, q / g]; }

  const api = {
    REASONS, CONDITIONS, CREASONS, reasonText,
    dist, angleDeg, lineIntersect, relEq,
    parseEl, sideKey, rayId, angleKey, elKey, measure, numericEqual, triElems,
    UnionFind, gcd, reduce
  };
  root.ProofModel = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
