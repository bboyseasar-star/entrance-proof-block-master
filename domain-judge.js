/*
 * domain-judge.js — 判定だけ（DOM を使わない）
 *
 * 「用意した正解1通りとの照合」ではなく、生徒が置いた事実だけで条件が成り立つかを計算する。
 *  1. 空欄が残っていれば採点しない（INCOMPLETE）。
 *  2. 「はじめ」の宣言から頂点の対応を決める（左右逆の宣言も、以後が同じ向きなら○）。
 *  3. 上から順にカードを読み、等式ごとに「数値として正しいか」「根拠で示せるか」「結論の先取りでないか」を調べ、
 *     示せた等式だけを「同じものの仲間」（UnionFind）に入れる。∠ACB＝90°、∠ADC＝90° のように値を通してもつながる。
 *  4. 条件のカードの時点で、選んだ条件に必要な事実（対応する辺・角・比）がそろっているかを計算する。
 *  5. 結論のカードが、問題の結論と同じか（等式の左右・比の向きをそろえた逆は○）を調べる。
 *  6. 細かい観点（criteria）は内部に残し、得点は課題ごとの2点（構造1点／根拠と結論1点）に集約する。
 */
(function (root) {
  'use strict';
  const M = root.ProofModel || (typeof require === 'function' ? require('./domain-model.js') : null);
  const Q = root.ProofQuestions || (typeof require === 'function' ? require('./questions.js') : null);

  const ACCEPT = {
    hat: { t1: ['tri'], t2: ['tri'] },
    eq: { reason: ['reason'], l: ['side', 'angle', 'value'], r: ['side', 'angle', 'value'] },
    ratio: { reason: ['reason'], rf: ['rf'] },
    cond: { cond: ['cond'], t1: ['tri'], t2: ['tri'] },
    concl: { creason: ['creason'], l: ['side', 'angle', 'rp'], r: ['side', 'angle', 'rp'] }
  };
  const VIEW_LABEL = { correspondence: '頂点の対応', order: 'カードの並び', fact: '事実', reason: '根拠', condition: '条件', circular: '結論の先取り', conclusion: '結論' };
  const STRUCTURE_VIEWS = new Set(['correspondence', 'order']);

  function sortStr(a) { return a.slice().sort().join(''); }

  // 条件が成り立つのに最低限いる等式・比のカードの枚数（合同は3つ、2組の角は2つ、比の条件は3つ＝比3つ／比2つと角1つ）
  const REQUIRED_FACTS = { SSS: 3, SAS: 3, ASA: 3, RHA: 3, RHS: 3, sSSS: 3, sSAS: 3, sAA: 2 };
  // 問題の正しい証明で使う条件で決める（生徒が選んだ条件ではない）
  function requiredFacts(problem) {
    const cc = (problem.canon || []).find(c => c.type === 'cond');
    const part = cc && problem.parts[cc.slots.cond];
    return (part && REQUIRED_FACTS[part.cid]) || (problem.relation === '∽' ? 2 : 3);
  }

  function judge(problem, board) {
    const parts = problem.parts, model = problem.model;
    const cards = (board && Array.isArray(board.cards)) ? board.cards : [];
    const errors = [], notes = [];
    const err = (view, text, card) => errors.push({ view, cat: STRUCTURE_VIEWS.has(view) ? 'structure' : 'content', text, card });
    const P = id => parts[id];
    const txt = id => (P(id) ? P(id).text : '□');
    const where = i => `上から${i + 1}枚目のカード`;

    /* 1. 空欄（書きかけ）は採点しない */
    if (!cards.length) return incomplete('カードがまだありません。');
    const blanks = [];
    cards.forEach((c, i) => {
      const acc = ACCEPT[c.type];
      if (!acc) { blanks.push({ card: i, slot: '?' }); return; }
      for (const s of Object.keys(acc)) if (!c.slots || !c.slots[s] || !P(c.slots[s])) blanks.push({ card: i, slot: s });
    });
    if (blanks.length) return incomplete('空いているところがあります。', blanks);
    // 穴に合わない種類のパーツ（ふつうは盤面が入れさせない）
    const kindOk = (c, s) => ACCEPT[c.type][s].indexOf(P(c.slots[s]).kind) >= 0;

    /* 2. 宣言 */
    const hatIdx = cards.findIndex(c => c.type === 'hat');
    if (hatIdx < 0) {
      err('correspondence', '「はじめ」のカード（△〜と△〜において）がありません。', -1);
      return finish(false);
    }
    if (hatIdx !== 0) err('order', '「はじめ」のカードは、いちばん上に置こう。', hatIdx);
    cards.forEach((c, i) => { if (c.type === 'hat' && i !== hatIdx) err('order', '「はじめ」のカードは1枚だけ使います。', i); });
    const hat = cards[hatIdx];
    if (!kindOk(hat, 't1') || !kindOk(hat, 't2')) { err('correspondence', '「はじめ」のカードには三角形を入れよう。', hatIdx); return finish(false); }
    const dL = P(hat.slots.t1).verts, dR = P(hat.slots.t2).verts;
    const tL = problem.target.L, tR = problem.target.R;
    let X, Y; // 生徒の左の三角形の頂点（正しい対応の順）と、対応する右の頂点
    if (sortStr(dL) === sortStr(tL) && sortStr(dR) === sortStr(tR)) { X = tL; Y = tR; }
    else if (sortStr(dL) === sortStr(tR) && sortStr(dR) === sortStr(tL)) { X = tR; Y = tL; }
    else {
      err('correspondence', `${txt(hat.slots.t1)} と ${txt(hat.slots.t2)} の組では証明できません。どの2つの三角形に注目するか、図で確かめよう。`, hatIdx);
      return finish(false);
    }
    const corr = {}; for (let i = 0; i < 3; i++) corr[X[i]] = Y[i];
    const declMap = {}; for (let i = 0; i < 3; i++) declMap[dL[i]] = dR[i];
    if (dL.some((v, i) => corr[v] !== dR[i])) err('correspondence', `${txt(hat.slots.t1)} と ${txt(hat.slots.t2)} は、頂点の順が対応していません。対応する頂点を同じ順に書こう。`, hatIdx);

    const TL = M.triElems(model, X), TR = M.triElems(model, Y);
    const setL = TL.all(), setR = TR.all();
    // アプリが置いた等式・比（左右とも固定）は、問題の向き（左の三角形のものが左）で書いてある。
    // そのうえで宣言だけ左右逆にしたときは、宣言と等式の左右がそろわないので構造の×（2026-12-12 決定）。
    // 左右の向きを持たない等式（共通な辺・角、∠ACB＝90° のような値との等式）だけなら当てはまらない。
    const directedEq = c => {
      const l = P(c.slots.l), r = P(c.slots.r);
      if (!l || !r || !l.src || !r.src) return false;
      if (M.parseEl(l.src).kind === 'value' || M.parseEl(r.src).kind === 'value') return false;
      return M.elKey(model, l.src) !== M.elKey(model, r.src);
    };
    const hasFixedFact = cards.some(c => {
      const fs = c.fixedSlots || [];
      return (c.type === 'eq' && fs.indexOf('l') >= 0 && fs.indexOf('r') >= 0 && directedEq(c)) || (c.type === 'ratio' && fs.indexOf('rf') >= 0);
    });
    if (hasFixedFact && X === tR) err('correspondence', `${txt(hat.slots.t1)} と ${txt(hat.slots.t2)} の左右が、下にある等式と逆です。等式の左に書いてある辺・角をふくむ三角形を、「はじめ」の左に書こう。`, hatIdx);

    /* 3. カードを上から読む */
    const factIndex = new Map();
    for (const f of problem.facts) factIndex.set([f.ka, f.kb].sort().join('|'), f);
    const uf = new M.UnionFind();
    const accepted = []; // 示せた等式 {ka, kb, text, card}
    const ratios = [];   // 示せた比 {x, y, p, q, text, card}
    let condIdx = -1, conclIdx = -1, condOK = false, condUsed = null, condCid = null;
    const eqText = c => `${txt(c.slots.l)}＝${txt(c.slots.r)}`;

    cards.forEach((c, i) => {
      if (c.type === 'eq') {
        if (condIdx >= 0) err('order', `${eqText(c)} は、条件のカードより前に置こう（条件を言う前に、等しいものを示す）。`, i);
        if (!kindOk(c, 'l') || !kindOk(c, 'r') || !kindOk(c, 'reason')) { err('fact', `${where(i)}の入れ方を確かめよう。`, i); return; }
        const ls = P(c.slots.l).src, rs = P(c.slots.r).src;
        const ka = M.elKey(model, ls), kb = M.elKey(model, rs), rid = P(c.slots.reason).rid;
        const fixedLR = (c.fixedSlots || []).indexOf('l') >= 0 && (c.fixedSlots || []).indexOf('r') >= 0;
        // 等式の向き（左の三角形のものを左に）
        if (!fixedLR && ka !== kb) {
          const lOnlyR = setR.has(ka) && !setL.has(ka), rOnlyL = setL.has(kb) && !setR.has(kb);
          if (lOnlyR && rOnlyL) err('correspondence', `${eqText(c)} は左右が逆です。「はじめ」で左に書いた三角形の辺・角を、等式の左に書こう。`, i);
        }
        if (ka === kb) {
          const kind = M.parseEl(ls).kind;
          const want = kind === 'side' ? 'common-side' : kind === 'angle' ? 'common-angle' : null;
          if (!want) { err('fact', `${eqText(c)} は、証明に使えない等式です。`, i); return; }
          // 「共通な辺・角」は、注目した2つの三角形の両方にあるものだけ（別名の角も正規化したキーで判定）
          if (!(setL.has(ka) && setR.has(ka))) {
            const word = kind === 'side' ? '辺' : '角';
            err('fact', `${eqText(c)} は使えません。${txt(c.slots.l)} は ${txt(hat.slots.t1)} と ${txt(hat.slots.t2)} の両方にある${word}ではないので、「共通な${word}」とはいえません。`, i);
            return;
          }
          if (rid !== want) { err('reason', `${eqText(c)} の根拠がちがいます。同じ${kind === 'side' ? '辺' : '角'}なので「${want === 'common-side' ? '共通な辺' : '共通な角'}」です。`, i); return; }
          accepted.push({ ka, kb, text: eqText(c), card: i });
          return;
        }
        const f = factIndex.get([ka, kb].sort().join('|'));
        if (f) {
          if (f.role === 'conclusion' || f.role === 'derived') {
            err('circular', f.msg || `${eqText(c)} は、合同・相似を示したあとでわかることです。証明の途中で使うと、結論の先取りになります。`, i);
            return;
          }
          if (f.role === 'split' || !f.reasons.length) { err('reason', f.msg || `${eqText(c)} は、1枚のカードの根拠では示せません。`, i); return; }
          if (f.reasons.indexOf(rid) < 0) { err('reason', `${eqText(c)} は正しいですが、根拠が「${txt(c.slots.reason)}」ではありません。`, i); return; }
          uf.union(ka, kb);
          accepted.push({ ka, kb, text: eqText(c), card: i });
          return;
        }
        if (M.numericEqual(model, ls, rs)) { notes.push(`${eqText(c)} は、この証明では根拠をもって示せないので使えません。`); return; }
        err('fact', `${eqText(c)} は成り立ちません。図で、どの辺・角どうしが等しいか確かめよう。`, i);
        return;
      }
      if (c.type === 'ratio') {
        if (condIdx >= 0) err('order', `${txt(c.slots.rf)} は、条件のカードより前に置こう。`, i);
        if (!kindOk(c, 'rf') || !kindOk(c, 'reason')) { err('fact', `${where(i)}の入れ方を確かめよう。`, i); return; }
        const pr = P(c.slots.rf), rid = P(c.slots.reason).rid;
        if (!pr.trueNumeric) { err('fact', `${pr.text} は成り立ちません。辺の長さを図で確かめよう。`, i); return; }
        // 比の向き（「はじめ」で左に書いた三角形の辺を、比の左に）
        {
          const sx = M.sideKey(pr.x[0], pr.x[1]), sy = M.sideKey(pr.y[0], pr.y[1]);
          if (setR.has(sx) && !setL.has(sx) && setL.has(sy) && !setR.has(sy)) err('correspondence', `${pr.text} は左右が逆です。「はじめ」で左に書いた三角形の辺を、比の左に書こう。`, i);
        }
        if ((problem.ratioReasons || []).indexOf(rid) < 0) { err('reason', `${pr.text} の根拠が「${txt(c.slots.reason)}」ではありません。`, i); return; }
        ratios.push({ x: M.sideKey(pr.x[0], pr.x[1]), y: M.sideKey(pr.y[0], pr.y[1]), p: pr.p, q: pr.q, text: pr.text, card: i });
        return;
      }
      if (c.type === 'cond') {
        if (condIdx >= 0) { err('order', '条件のカードは1枚だけ使います。', i); return; }
        condIdx = i;
        if (!kindOk(c, 't1') || !kindOk(c, 't2') || !kindOk(c, 'cond')) { err('condition', `${where(i)}の入れ方を確かめよう。`, i); return; }
        const C1 = P(c.slots.t1).verts, C2 = P(c.slots.t2).verts;
        const same = sortStr(C1) === sortStr(dL) && sortStr(C2) === sortStr(dR) && C1.every((v, k) => declMap[v] === C2[k]);
        if (!same) {
          const expr = `${txt(c.slots.t1)} ${problem.relation} ${txt(c.slots.t2)}`;
          // (a) 宣言とくらべて左右だけ逆（対応は宣言どおり）
          const swapped = sortStr(C1) === sortStr(dR) && sortStr(C2) === sortStr(dL) && C2.every((v, k) => declMap[v] === C1[k]);
          // 宣言と同じ2つの三角形か
          const samePair = (sortStr(C1) === sortStr(dL) && sortStr(C2) === sortStr(dR)) || (sortStr(C1) === sortStr(dR) && sortStr(C2) === sortStr(dL));
          // 条件のカードそのものは正しい対応か（向きは問わない）
          const condTrue = (sortStr(C1) === sortStr(X) && C1.every((v, k) => corr[v] === C2[k])) || (sortStr(C2) === sortStr(X) && C2.every((v, k) => corr[v] === C1[k]));
          const declTrue = dL.every((v, k) => corr[v] === dR[k]);
          let msg;
          if (swapped) msg = `${expr} の左右が、「はじめ」のカードと逆になっています。「はじめ」と同じ順に書こう。`;
          else if (!samePair) msg = `${expr} は、「はじめ」のカードと三角形の組がちがいます。`;
          else if (condTrue && !declTrue) msg = `${expr} は、「はじめ」のカードと頂点の順がそろっていません。`; // (c) 宣言側にすでに対応ずれの指摘が出る
          else msg = `${expr} は、頂点の対応がずれています。`; // (b)
          err('correspondence', msg, i);
        }
        const cid = P(c.slots.cond).cid, cdef = M.CONDITIONS[cid];
        condCid = cid;
        const family = problem.relation === '≡' ? 'cong' : 'sim';
        if (cdef.family !== family) { err('condition', `「${txt(c.slots.cond)}」は${cdef.family === 'cong' ? '合同' : '相似'}の条件です。この問題は${family === 'cong' ? '合同' : '相似'}を示します。`, i); return; }
        const res = holds(cid);
        if (res) { condOK = true; condUsed = res; return; }
        const other = Object.keys(M.CONDITIONS).filter(k => M.CONDITIONS[k].family === family && k !== cid).find(k => holds(k));
        if (other) err('condition', `置いた事実で成り立つのは「${M.CONDITIONS[other].text.replace(/から$/, '')}」です。選んだ条件「${txt(c.slots.cond).replace(/から$/, '')}」には合いません。`, i);
        else err('condition', `「${txt(c.slots.cond).replace(/から$/, '')}」に必要な事実が、まだそろっていません。どの辺・角（比）が対応しているかを確かめよう。`, i);
        return;
      }
      if (c.type === 'concl') {
        if (conclIdx >= 0) { err('order', '結論のカードは1枚だけ使います。', i); return; }
        conclIdx = i;
        if (condIdx < 0) err('circular', '結論は、合同・相似を示したあと（条件のカードの下）に書こう。', i);
        checkConclusion(c, i);
        return;
      }
    });
    if (conclIdx >= 0) cards.forEach((c, i) => { if (i > conclIdx && (c.type === 'eq' || c.type === 'ratio' || c.type === 'cond')) err('order', '結論のカードは、いちばん下に置こう。', i); });

    /* 必要なカードがあるか */
    // 等式・比のカードの枚数（同じ等式・比の重ねは1枚と数える）。問題の条件に必要な枚数（REQUIRED_FACTS）に
    // 足りなければ、証明の形ができていないので構造の1点も与えない（2026-12-12 決定）
    {
      const seen = new Set();
      cards.forEach(c => {
        if (c.type === 'eq' && P(c.slots.l) && P(c.slots.r) && P(c.slots.l).src && P(c.slots.r).src) seen.add('e|' + [M.elKey(model, P(c.slots.l).src), M.elKey(model, P(c.slots.r).src)].sort().join('|'));
        else if (c.type === 'ratio' && P(c.slots.rf)) seen.add('r|' + c.slots.rf);
      });
      const need = requiredFacts(problem);
      if (seen.size < need) err('order', `等しい辺・角${problem.relation === '∽' ? '（比）' : ''}のカードが足りません。条件を言う前に、必要な等式${problem.relation === '∽' ? '・比' : ''}をすべて書こう。`, -1);
    }
    if (condIdx < 0) {
      err('correspondence', `${problem.relation === '≡' ? '合同' : '相似'}の式（条件のカード）がありません。`, -1);
      err('condition', '合同・相似の条件がまだ書かれていません。', -1);
    }
    if (problem.conclusion.kind !== 'none' && conclIdx < 0) err('conclusion', '結論のカードがありません。', -1);

    /* 正しいが使わない事実・余分な事実の一言 */
    if (condOK && condUsed) {
      const usedRoots = new Set(condUsed.keys.map(k => uf.find(k)));
      if (condCid === 'sAA' && condUsed.anglePairs >= 3) notes.push('角は2組で十分です（3組とも正しいので○）。');
      for (const a of accepted) {
        if (a.ka === a.kb) { if (!condUsed.keys.includes(a.ka)) notes.push(`${a.text} は正しいですが、今回の証明では使いません。`); continue; }
        if (!usedRoots.has(uf.find(a.ka)) && !(condCid === 'sAA')) notes.push(`${a.text} は正しいですが、今回の証明では使いません。`);
      }
      for (const r of ratios) if (!condUsed.ratioCards.has(r.card)) notes.push(`${r.text} は正しいですが、今回の証明では使いません。`);
    }
    return finish(true);

    /* ---------- 条件の計算 ---------- */
    // 共通な辺・角（同じキー）も、カードで示したときだけ数える（必要なカードが足りないときは×）
    function linked(a, b) { return a === b ? accepted.some(x => x.ka === a && x.kb === a) : uf.same(a, b); }
    function sidePair(i, j) { const a = TL.side(i, j), b = TR.side(i, j); return linked(a, b) ? [a, b] : null; }
    function anglePair(i) { const a = TL.angle(i), b = TR.angle(i); return linked(a, b) ? [a, b] : null; }
    function isRight(i) { const v = X[i], o = X.filter(z => z !== v); return Math.abs(M.angleDeg(model.pts[o[0]], model.pts[v], model.pts[o[1]]) - 90) < 1e-6; }
    function ratioCover() {
      // 比のカードを、対応する辺の組（i,j）と向き（左:右 か 右:左）に読みかえる
      const out = [];
      for (const r of ratios) {
        for (const [i, j] of [[0, 1], [1, 2], [0, 2]]) {
          const sl = TL.side(i, j), sr = TR.side(i, j);
          if (r.x === sl && r.y === sr) out.push({ pair: i + '' + j, o: 'LR', val: [r.p, r.q], card: r.card });
          if (r.x === sr && r.y === sl) out.push({ pair: i + '' + j, o: 'RL', val: [r.q, r.p], card: r.card });
        }
      }
      return out;
    }
    function holds(cid) {
      const keys = [];
      const use = (...prs) => { prs.forEach(p => keys.push(p[0], p[1])); };
      const tri = [0, 1, 2];
      if (cid === 'SSS') { const a = sidePair(0, 1), b = sidePair(1, 2), c = sidePair(0, 2); if (a && b && c) { use(a, b, c); return { keys, ratioCards: new Set() }; } return null; }
      if (cid === 'SAS') {
        for (const i of tri) { const [j, k] = tri.filter(x => x !== i); const a = sidePair(i, j), b = sidePair(i, k), g = anglePair(i); if (a && b && g) { use(a, b, g); return { keys, ratioCards: new Set() }; } }
        return null;
      }
      if (cid === 'ASA') {
        for (const [i, j] of [[0, 1], [1, 2], [0, 2]]) { const s = sidePair(i, j), a = anglePair(i), b = anglePair(j); if (s && a && b) { use(s, a, b); return { keys, ratioCards: new Set() }; } }
        return null;
      }
      if (cid === 'RHA' || cid === 'RHS') {
        for (const i of tri) {
          if (!isRight(i)) continue;
          const [j, k] = tri.filter(x => x !== i);
          const ra = anglePair(i), hyp = sidePair(j, k);
          if (!ra || !hyp) continue;
          const third = cid === 'RHA' ? (anglePair(j) || anglePair(k)) : (sidePair(i, j) || sidePair(i, k));
          if (third) { use(ra, hyp, third); return { keys, ratioCards: new Set() }; }
        }
        return null;
      }
      if (cid === 'sAA') {
        const prs = tri.map(anglePair).filter(Boolean);
        if (prs.length >= 2) { use(...prs); return { keys, ratioCards: new Set(), anglePairs: prs.length }; }
        return null;
      }
      const pk = (i, j) => (i < j ? i + '' + j : j + '' + i);
      const cov = ratioCover();
      const sameVal = (a, b) => a[0] * b[1] === a[1] * b[0];
      if (cid === 'sSSS') {
        for (const o of ['LR', 'RL']) {
          const list = cov.filter(c => c.o === o);
          for (const base of list) {
            const pick = ['01', '12', '02'].map(p => list.find(c => c.pair === p && sameVal(c.val, base.val)));
            if (pick.every(Boolean)) return { keys, ratioCards: new Set(pick.map(c => c.card)) };
          }
        }
        return null;
      }
      if (cid === 'sSAS') {
        for (const i of tri) {
          const [j, k] = tri.filter(x => x !== i);
          const g = anglePair(i);
          if (!g) continue;
          for (const o of ['LR', 'RL']) {
            const a = cov.find(c => c.o === o && c.pair === pk(i, j));
            const b = a && cov.find(c => c.o === o && c.pair === pk(i, k) && sameVal(c.val, a.val));
            if (a && b) { use(g); return { keys, ratioCards: new Set([a.card, b.card]) }; }
          }
        }
        return null;
      }
      return null;
    }

    function checkConclusion(c, i) {
      const cc = problem.conclusion;
      if (!kindOk(c, 'l') || !kindOk(c, 'r') || !kindOk(c, 'creason')) { err('conclusion', '結論のカードの入れ方を確かめよう。', i); return; }
      if (cc.kind === 'none') { err('conclusion', 'この問題では、合同・相似の式が結論です。結論のカードは使いません。', i); return; }
      const crid = P(c.slots.creason).crid;
      const lp = P(c.slots.l), rp = P(c.slots.r);
      let match = false;
      if (cc.kind === 'eq' && lp.kind !== 'rp' && rp.kind !== 'rp') {
        const got = [M.elKey(model, lp.src), M.elKey(model, rp.src)].sort().join('|');
        const want = [M.elKey(model, cc.a), M.elKey(model, cc.b)].sort().join('|');
        match = got === want;
      }
      if (cc.kind === 'ratio' && lp.kind === 'rp' && rp.kind === 'rp') {
        const k = pr => M.sideKey(pr[0], pr[1]);
        const sl = [k(lp.x), k(lp.y)], sr = [k(rp.x), k(rp.y)];
        const wa = [k(cc.a[0]), k(cc.a[1])], wb = [k(cc.b[0]), k(cc.b[1])];
        const eq2 = (u, v) => u[0] === v[0] && u[1] === v[1];
        const rev = u => [u[1], u[0]];
        match = (eq2(sl, wa) && eq2(sr, wb)) || (eq2(sl, wb) && eq2(sr, wa)) ||
          (eq2(sl, rev(wa)) && eq2(sr, rev(wb))) || (eq2(sl, rev(wb)) && eq2(sr, rev(wa)));
        if (!match && ((eq2(sl, wa) && eq2(sr, rev(wb))) || (eq2(sl, rev(wa)) && eq2(sr, wb)) || (eq2(sl, wb) && eq2(sr, rev(wa))) || (eq2(sl, rev(wb)) && eq2(sr, wa)))) {
          err('conclusion', `${lp.text}＝${rp.text} は、比の向きがそろっていません。どちらの比も「同じ三角形の辺:もう一方の三角形の辺」の順に書こう。`, i);
          return;
        }
      }
      if (!match) { err('conclusion', `${lp.text}＝${rp.text} は、この問題で示したいこと（結論）ではありません。問題文の結論を確かめよう。`, i); return; }
      if (crid !== cc.cr) err('conclusion', `結論の根拠「${P(c.slots.creason).text}」がちがいます。${problem.relation === '≡' ? '合同' : '相似'}な図形の、対応する${cc.kind === 'ratio' ? '辺の比' : (M.parseEl(cc.a).kind === 'angle' ? '角' : '辺')}について言おう。`, i);
    }

    function finish(pairOK) {
      const views = [...new Set(errors.map(e => e.view))];
      const p1 = pairOK && !errors.some(e => e.cat === 'structure') ? 1 : 0;
      const p2 = pairOK && !errors.some(e => e.cat === 'content') ? 1 : 0;
      const criteria = Object.keys(VIEW_LABEL).map(v => ({ criterionId: v, passed: pairOK && !errors.some(e => e.view === v), evidence: errors.filter(e => e.view === v).map(e => e.text) }));
      return {
        status: p1 && p2 ? 'CORRECT' : 'INCORRECT', points: [p1, p2], score: p1 + p2, pairOK,
        errors, notes: [...new Set(notes)], views, viewLabels: views.map(v => VIEW_LABEL[v]), criteria,
        independentEligible: true, independentCorrect: !!(p1 && p2)
      };
    }
    function incomplete(message, list) {
      return { status: 'INCOMPLETE', message, blanks: list || [], points: [0, 0], score: 0, errors: [], notes: [], views: [], viewLabels: [], criteria: [] };
    }
  }

  const api = { judge, ACCEPT, VIEW_LABEL, REQUIRED_FACTS, requiredFacts };
  root.ProofJudge = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
