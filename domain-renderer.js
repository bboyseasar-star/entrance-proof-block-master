/*
 * domain-renderer.js — 図（SVG）とカードの描画（文字列を返す。DOM に依存しない）
 *
 * 図の部品（辺・等しい辺の印・角の印・直角・平行の矢印・光らせる強調）は、
 * 既存の証明ブロックアプリ（よしはるさん自作）の SVGContext の考え方を移して直したもの。
 * - 色は CSS 変数（style.css の .fig 以下）で決める。強調は「太さ＋破線＋色」で、色だけに頼らない。
 * - 図は動かさない（頂点ドラッグは使わない）。ヒントで光らせる対象は引数で渡す。
 */
(function (root) {
  'use strict';
  const M = root.ProofModel || (typeof require === 'function' ? require('./domain-model.js') : null);

  // 図の幅は固定、高さは図の縦横比で決める（H_MIN〜H_MAX）。H は互換のための最大値
  const W = 440, H_MIN = 220, H_MAX = 380, H = H_MAX, PAD = 34;
  const LABEL_R = 16, FONT = 19;
  const LEN_NEAR_MARGIN = 2; // 長さの数は、自分の辺がほかの辺より（この px 以上）近い位置に置く

  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const f1 = v => Math.round(v * 10) / 10;

  /* ---------- 座標をSVGの大きさに合わせる ---------- */
  function fit(problem) {
    const m = problem.model, pts = m.pts;
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    const grow = (x, y) => { minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y); };
    Object.values(pts).forEach(p => grow(p.x, p.y));
    (m.circles || []).forEach(c => { const o = pts[c.c]; grow(o.x - c.r, o.y - c.r); grow(o.x + c.r, o.y + c.r); });
    const dx = Math.max(maxX - minX, 1e-6), dy = Math.max(maxY - minY, 1e-6);
    const s = Math.min((W - 2 * PAD) / dx, (H_MAX - 2 * PAD) / dy);
    const h = Math.min(H_MAX, Math.max(H_MIN, Math.ceil(s * dy + 2 * PAD)));
    const ox = (W - s * dx) / 2 - s * minX, oy = (h - s * dy) / 2 - s * minY;
    const px = {};
    for (const k of Object.keys(pts)) px[k] = { x: pts[k].x * s + ox, y: pts[k].y * s + oy };
    return { px, s, H: h, circles: (m.circles || []).map(c => ({ x: px[c.c].x, y: px[c.c].y, r: c.r * s })) };
  }

  /* ---------- 文字の置き場所（重ならないように選ぶ） ---------- */
  function boxAt(x, y, text) {
    const w = FONT * 0.62 * String(text).length + 4, h = FONT + 2;
    return { x: x - w / 2, y: y - h / 2, w, h, cx: x, cy: y };
  }
  function boxesOverlap(a, b, gap) {
    const g = gap || 0;
    return a.x < b.x + b.w + g && b.x < a.x + a.w + g && a.y < b.y + b.h + g && b.y < a.y + a.h + g;
  }
  function segHitsBox(p, q, b) {
    // 線分と長方形の交わり（端の点が中にある・4辺と交わる）
    const inside = pt => pt.x > b.x && pt.x < b.x + b.w && pt.y > b.y && pt.y < b.y + b.h;
    if (inside(p) || inside(q)) return true;
    const c = [{ x: b.x, y: b.y }, { x: b.x + b.w, y: b.y }, { x: b.x + b.w, y: b.y + b.h }, { x: b.x, y: b.y + b.h }];
    for (let i = 0; i < 4; i++) if (segCross(p, q, c[i], c[(i + 1) % 4])) return true;
    return false;
  }
  function segCross(a, b, c, d) {
    const o = (p, q, r) => (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
    const d1 = o(c, d, a), d2 = o(c, d, b), d3 = o(a, b, c), d4 = o(a, b, d);
    return ((d1 > 0) !== (d2 > 0)) && ((d3 > 0) !== (d4 > 0));
  }
  function circleHitsBox(c, b) {
    // 円周が長方形を通るか（中心からの距離が r をはさむ）
    const nx = Math.max(b.x, Math.min(c.x, b.x + b.w)), ny = Math.max(b.y, Math.min(c.y, b.y + b.h));
    const near = Math.hypot(nx - c.x, ny - c.y);
    const far = Math.max(...[[b.x, b.y], [b.x + b.w, b.y], [b.x, b.y + b.h], [b.x + b.w, b.y + b.h]].map(([x, y]) => Math.hypot(x - c.x, y - c.y)));
    return near < c.r && far > c.r;
  }

  // 点と線分の距離
  function distPointSeg(c, p, q) {
    const vx = q.x - p.x, vy = q.y - p.y, L2 = vx * vx + vy * vy || 1;
    const t = Math.max(0, Math.min(1, ((c.x - p.x) * vx + (c.y - p.y) * vy) / L2));
    return Math.hypot(c.x - (p.x + vx * t), c.y - (p.y + vy * t));
  }
  // 線分 pq が、点 a・b を通る直線の上にあるか（同じ直線上の辺）
  function onSameLine(a, b, p, q) {
    const L = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    const d = r => Math.abs((b.x - a.x) * (r.y - a.y) - (b.y - a.y) * (r.x - a.x)) / L;
    return d(p) < 0.5 && d(q) < 0.5;
  }
  // 長さの数（中心 c）にいちばん近い辺が、自分の辺（a-b）か。同じ直線上の辺は比べない
  function lenNearestOk(segsPx, a, b, c) {
    const own = distPointSeg(c, a, b);
    return segsPx.every(([p, q]) => onSameLine(a, b, p, q) || distPointSeg(c, p, q) > own + LEN_NEAR_MARGIN);
  }

  function layout(problem) {
    const f = fit(problem), m = problem.model, px = f.px, H = f.H;
    const names = problem.names || {};
    const nm = k => (names[k] !== undefined ? names[k] : k);
    const segs = m.segs.map(([a, b]) => [px[a], px[b]]);
    const placed = [];
    const dots = m.labels.map(k => px[k]);
    const blocked = box => placed.some(b => boxesOverlap(b, box, 3)) || segs.some(([p, q]) => segHitsBox(p, q, shrink(box, 1.5))) ||
      dots.some(d => d.x > box.x - 3 && d.x < box.x + box.w + 3 && d.y > box.y - 3 && d.y < box.y + box.h + 3) ||
      f.circles.some(c => circleHitsBox(c, shrink(box, 1.5))) || box.x < 2 || box.y < 2 || box.x + box.w > W - 2 || box.y + box.h > H - 2;
    // 長さの数（先に置く。線分の外側に）
    const lenLabels = [];
    for (const mk of m.marks.filter(x => x.t === 'len')) {
      const a = px[mk.a], b = px[mk.b], away = px[mk.away];
      const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2, L = Math.hypot(b.x - a.x, b.y - a.y);
      let nx = -(b.y - a.y) / L, ny = (b.x - a.x) / L;
      if ((away.x - mx) * nx + (away.y - my) * ny > 0) { nx = -nx; ny = -ny; }
      // 外側を先に、だめなら内側も試す。どの候補も「いちばん近い辺＝自分の辺」でなければ使わない（置けなければ図を作り直す）
      let best = null;
      search:
      for (const side of [1, -1]) for (const d of [14, 18, 23, 28]) for (const sh of [0, -0.15, 0.15, -0.25, 0.25, -0.33, 0.33]) {
        const cx = mx + side * nx * d + (b.x - a.x) * sh, cy = my + side * ny * d + (b.y - a.y) * sh;
        const box = boxAt(cx, cy, mk.text);
        if (!blocked(box) && lenNearestOk(segs, a, b, { x: cx, y: cy })) { best = box; break search; }
        if (!best) best = { ...box, bad: true };
      }
      if (!best.bad) placed.push(best);
      lenLabels.push({ text: mk.text, a: mk.a, b: mk.b, box: best });
    }
    // 頂点の名前: 点から出る線の向きから、いちばん空いている向きを選ぶ
    const ptLabels = [];
    for (const k of m.labels) {
      const p = px[k];
      const dirs = [];
      for (const [a, b] of m.segs) {
        for (const [u, v] of [[a, b], [b, a]]) {
          if (u === k) dirs.push(Math.atan2(px[v].y - p.y, px[v].x - p.x));
        }
        // 線分の途中にある点
        if (a !== k && b !== k) {
          const A = px[a], B = px[b], L = Math.hypot(B.x - A.x, B.y - A.y);
          const cross = Math.abs((B.x - A.x) * (p.y - A.y) - (B.y - A.y) * (p.x - A.x)) / L;
          const tt = ((p.x - A.x) * (B.x - A.x) + (p.y - A.y) * (B.y - A.y)) / (L * L);
          if (cross < 0.5 && tt > 0 && tt < 1) { dirs.push(Math.atan2(B.y - p.y, B.x - p.x)); dirs.push(Math.atan2(A.y - p.y, A.x - p.x)); }
        }
      }
      for (const c of f.circles) {
        if (Math.abs(Math.hypot(p.x - c.x, p.y - c.y) - c.r) < 1) { const t = Math.atan2(p.y - c.y, p.x - c.x); dirs.push(t + Math.PI / 2, t - Math.PI / 2); }
      }
      const cands = [];
      for (let i = 0; i < 24; i++) {
        const t = -Math.PI + i * Math.PI / 12;
        const gap = dirs.length ? Math.min(...dirs.map(d => { let x = Math.abs(t - d) % (2 * Math.PI); return x > Math.PI ? 2 * Math.PI - x : x; })) : Math.PI;
        cands.push({ t, gap });
      }
      cands.sort((a, b) => b.gap - a.gap);
      let best = null;
      for (const r of [LABEL_R, LABEL_R + 5, LABEL_R + 10]) {
        for (const c of cands) {
          const box = boxAt(p.x + Math.cos(c.t) * r, p.y + Math.sin(c.t) * r + 1, nm(k));
          if (!blocked(box)) { best = box; break; }
        }
        if (best) break;
      }
      if (!best) best = { ...boxAt(p.x + Math.cos(cands[0].t) * LABEL_R, p.y + Math.sin(cands[0].t) * LABEL_R, nm(k)), bad: true };
      if (!best.bad) placed.push(best);
      ptLabels.push({ key: k, text: nm(k), box: best });
    }
    return { ...f, ptLabels, lenLabels, W, H };
  }
  function shrink(b, d) { return { x: b.x + d, y: b.y + d, w: b.w - 2 * d, h: b.h - 2 * d }; }

  /* ---------- 図の部品 ---------- */
  function lineEl(a, b, cls) { return `<line class="${cls}" x1="${f1(a.x)}" y1="${f1(a.y)}" x2="${f1(b.x)}" y2="${f1(b.y)}"/>`; }
  function tick(a, b, n, cls) {
    const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2, L = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    const ux = (b.x - a.x) / L, uy = (b.y - a.y) / L, nx = -uy * 7, ny = ux * 7;
    let s = '';
    for (let i = 0; i < n; i++) {
      const off = (i - (n - 1) / 2) * 5, tx = mx + ux * off, ty = my + uy * off;
      s += lineEl({ x: tx - nx, y: ty - ny }, { x: tx + nx, y: ty + ny }, cls || 'mk');
    }
    return s;
  }
  function arcPath(A, V, B, r) {
    const a1 = Math.atan2(A.y - V.y, A.x - V.x);
    let d = Math.atan2(B.y - V.y, B.x - V.x) - a1;
    if (d > Math.PI) d -= 2 * Math.PI;
    if (d < -Math.PI) d += 2 * Math.PI;
    const a3 = a1 + d;
    const x1 = V.x + r * Math.cos(a1), y1 = V.y + r * Math.sin(a1), x3 = V.x + r * Math.cos(a3), y3 = V.y + r * Math.sin(a3);
    return `M ${f1(x1)} ${f1(y1)} A ${r} ${r} 0 0 ${d > 0 ? 1 : 0} ${f1(x3)} ${f1(y3)}`;
  }
  function angleMark(A, V, B, n, cls, r0) {
    let s = '';
    for (let i = 0; i < n; i++) s += `<path class="${cls || 'amk'}" d="${arcPath(A, V, B, (r0 || 24) + i * 6)}"/>`;
    return s;
  }
  function rightMark(A, V, B, cls) {
    const u = (P) => { const L = Math.hypot(P.x - V.x, P.y - V.y) || 1; return { x: (P.x - V.x) / L, y: (P.y - V.y) / L }; };
    const s = 13, ua = u(A), ub = u(B);
    const p1 = { x: V.x + ua.x * s, y: V.y + ua.y * s }, p3 = { x: V.x + ub.x * s, y: V.y + ub.y * s }, p2 = { x: p1.x + ub.x * s, y: p1.y + ub.y * s };
    return `<path class="${cls || 'amk'}" d="M ${f1(p1.x)} ${f1(p1.y)} L ${f1(p2.x)} ${f1(p2.y)} L ${f1(p3.x)} ${f1(p3.y)}"/>`;
  }
  function parallelArrow(a, b, n) {
    const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2, ang = Math.atan2(b.y - a.y, b.x - a.x);
    let s = '';
    for (let i = 0; i < n; i++) {
      const cx = mx + Math.cos(ang) * (i * 7), cy = my + Math.sin(ang) * (i * 7), z = 8;
      const p1 = { x: cx - z * Math.cos(ang - Math.PI / 6), y: cy - z * Math.sin(ang - Math.PI / 6) }, p2 = { x: cx - z * Math.cos(ang + Math.PI / 6), y: cy - z * Math.sin(ang + Math.PI / 6) };
      s += `<path class="mk" d="M ${f1(p1.x)} ${f1(p1.y)} L ${f1(cx)} ${f1(cy)} L ${f1(p2.x)} ${f1(p2.y)}"/>`;
    }
    return s;
  }

  // highlights: [{t:'tri',v:'AOE',c:'a'|'b'}, {t:'seg',a,b}, {t:'ang',a,v,b}]
  function toSvg(problem, highlights, idPrefix) {
    const L = layout(problem), px = L.px, m = problem.model;
    const id = idPrefix || 'fig';
    let body = '';
    // 強調（下に敷く）
    let hl = '';
    for (const h of highlights || []) {
      if (h.t === 'tri') hl += `<polygon class="hl-tri hl-${h.c || 'a'}" points="${h.v.split('').map(k => `${f1(px[k].x)},${f1(px[k].y)}`).join(' ')}"/>`;
    }
    body += hl;
    for (const c of L.circles) body += `<circle class="ln" cx="${f1(c.x)}" cy="${f1(c.y)}" r="${f1(c.r)}"/>`;
    for (const [a, b] of m.segs) body += lineEl(px[a], px[b], 'ln');
    let hl2 = '';
    for (const h of highlights || []) {
      if (h.t === 'seg') hl2 += lineEl(px[h.a], px[h.b], 'hl-seg');
      if (h.t === 'ang') hl2 += `<path class="hl-ang" d="${arcPath(px[h.a], px[h.v], px[h.b], 22)}"/>`;
    }
    for (const mk of m.marks) {
      if (mk.t === 'tick') body += tick(px[mk.a], px[mk.b], mk.n);
      if (mk.t === 'arc') body += angleMark(px[mk.a], px[mk.v], px[mk.b], mk.n);
      if (mk.t === 'right') body += rightMark(px[mk.a], px[mk.v], px[mk.b]);
      if (mk.t === 'par') body += parallelArrow(px[mk.a], px[mk.b], mk.n);
    }
    body += hl2;
    for (const k of m.labels) body += `<circle class="dot" cx="${f1(px[k].x)}" cy="${f1(px[k].y)}" r="3.5"/>`;
    for (const l of L.lenLabels) body += `<text class="len" x="${f1(l.box.cx)}" y="${f1(l.box.cy)}" text-anchor="middle" dominant-baseline="central">${esc(l.text)}</text>`;
    for (const l of L.ptLabels) body += `<text class="lb" x="${f1(l.box.cx)}" y="${f1(l.box.cy)}" text-anchor="middle" dominant-baseline="central">${esc(l.text)}</text>`;
    const title = '問題の図';
    return `<svg class="fig" viewBox="0 0 ${W} ${L.H}" role="img" aria-labelledby="${id}-t ${id}-d" preserveAspectRatio="xMidYMid meet"><title id="${id}-t">${title}</title><desc id="${id}-d">${esc(problem.desc)}</desc>${body}</svg>`;
  }

  /* ---------- カードの文 ---------- */
  const CARD_LABEL = { hat: 'はじめ', eq: '等式', ratio: '比', cond: '条件', concl: '結論' };
  // 各カードの文の並び（穴は {slot}）
  function cardPattern(type, relation) {
    if (type === 'hat') return ['{t1}', ' と ', '{t2}', ' において、'];
    if (type === 'eq') return ['{reason}', '、', '{l}', ' ＝ ', '{r}'];
    if (type === 'ratio') return ['{reason}', '、', '{rf}'];
    if (type === 'cond') return ['{cond}', '、', '{t1}', ` ${relation} `, '{t2}'];
    return ['{creason}', '、', '{l}', ' ＝ ', '{r}'];
  }
  const SLOT_HINT = { t1: '三角形', t2: '三角形', reason: '根拠', l: '辺・角', r: '辺・角', rf: '比', cond: '条件', creason: '結論の根拠' };
  function slotHint(type, slot) {
    if (type === 'concl' && (slot === 'l' || slot === 'r')) return '辺・角・比';
    return SLOT_HINT[slot] || '';
  }

  const api = { W, H, H_MIN, H_MAX, fit, layout, toSvg, boxesOverlap, segHitsBox, circleHitsBox, distPointSeg, onSameLine, lenNearestOk, cardPattern, CARD_LABEL, slotHint, esc };
  root.ProofRenderer = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
