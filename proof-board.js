/*
 * proof-board.js — 証明のワークスペースとパーツ置き場の操作（ドラッグ・タップ・キーボード）
 *
 * - ドラッグは Pointer Events で自作（マウス・タッチ・ペン共通。外部部品なし）。
 *   タッチでは、パーツ・穴・カード見本の上を縦になでるとページ（置き場）がスクロールする（touch-action: pan-y）。
 *   ドラッグは「横に動かす」か「長押し（LONG_PRESS_MS）してから動かす」で始まる。カードのつまみ（⋮⋮）はすぐにドラッグ。
 *   ドラッグ中に、ワークスペースや画面の上下の端へ近づくと自動でスクロールする。
 * - タップ: 「穴 → パーツ」「パーツ → 穴」のどちらの順でも入れられる。カードはタップで適切な位置へ足す。
 * - キーボード: Tab で移動、Enter で選ぶ・入れる、カードのつまみで上下の矢印キー、穴で Delete、Esc で取り消し。
 * - カードの位置の決まり（既存の証明ブロックアプリの isInvalidSnap・一番近い境目に吸い付く考え方を DOM から切り離して移した）:
 *   「はじめ」はいちばん上だけ。動かせないカード（最初から置いてあるもの）より上には入れない。
 * - 盤面の操作（ops）は DOM を使わないので、node のテストからも呼べる。
 */
(function (root) {
  'use strict';
  const R = root.ProofRenderer || (typeof require === 'function' ? require('./domain-renderer.js') : null);
  const J = root.ProofJudge || (typeof require === 'function' ? require('./domain-judge.js') : null);

  const LIMIT = { hat: 1, cond: 1, concl: 1, eq: 6, ratio: 4 };
  const SLOT_NAMES = { hat: ['t1', 't2'], eq: ['reason', 'l', 'r'], ratio: ['reason', 'rf'], cond: ['cond', 't1', 't2'], concl: ['creason', 'l', 'r'] };
  const DRAG_START_PX = 6;
  const SNAP_PX = 44;
  const SUPPRESS_CLICK_MS = 250;
  const LONG_PRESS_MS = 320;      // タッチで、この時間押し続けたらどの向きにもドラッグできる
  const EDGE_PX = 48;             // ドラッグ中、端からこの距離に入ると自動スクロール
  const EDGE_SPEED = 14;          // 自動スクロールの最大の速さ（px／フレーム）
  const HAT_STAY_MSG = '「はじめ」のカードは、いちばん上から動かせません。';
  const reducedMotion = () => !!(root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const narrowScreen = () => !!(root.matchMedia && root.matchMedia('(max-width: 900px)').matches);
  const scrollOpt = block => ({ behavior: reducedMotion() ? 'auto' : 'smooth', block: block || 'center' });

  /* ================= 盤面の操作（DOM なし） ================= */
  const ops = {
    init(cards) {
      let n = 0;
      const out = { cards: (cards || []).map(c => ({ uid: 'c' + (++n), type: c.type, slots: { ...c.slots }, fixed: !!c.fixed, fixedSlots: (c.fixedSlots || []).slice() })), next: n };
      return out;
    },
    accepts(type, slot, kind) { return !!(J.ACCEPT[type] && J.ACCEPT[type][slot] && J.ACCEPT[type][slot].indexOf(kind) >= 0); },
    count(board, type) { return board.cards.filter(c => c.type === type).length; },
    canAdd(board, type) { return ops.count(board, type) < (LIMIT[type] || 0); },
    // 置ける位置（0..n）。moving は動かしているカードの番号（そのカードを除いて考える）
    validIndexes(board, type, moving) {
      const list = board.cards.filter((c, i) => i !== moving);
      const out = [];
      // 動かせないカードより上には入れない（「はじめ」を除く）。「はじめ」は 0 だけ
      let minIdx = 0;
      list.forEach((c, i) => { if (c.fixed) minIdx = Math.max(minIdx, c.type === 'hat' ? i + 1 : minIdx); });
      if (type === 'hat') { if (!list.some(c => c.type === 'hat')) out.push(0); return out; }
      const hatTop = list.length && list[0].type === 'hat' ? 1 : 0;
      for (let i = Math.max(minIdx, hatTop); i <= list.length; i++) out.push(i);
      return out;
    },
    autoIndex(board, type) {
      const cards = board.cards;
      if (type === 'hat') return 0;
      const firstOf = t => cards.findIndex(c => c.type === t);
      if (type === 'eq' || type === 'ratio') {
        const ci = firstOf('cond'), ki = firstOf('concl');
        if (ci >= 0) return ci;
        if (ki >= 0) return ki;
        return cards.length;
      }
      if (type === 'cond') { const ki = firstOf('concl'); return ki >= 0 ? ki : cards.length; }
      return cards.length;
    },
    addCard(board, type, index) {
      if (!ops.canAdd(board, type)) return { ok: false, msg: type === 'eq' || type === 'ratio' ? 'これ以上はカードを置けません。' : 'このカードは1枚だけ使います。もう置いてあります。' };
      const valid = ops.validIndexes(board, type, -1);
      if (!valid.length) return { ok: false, msg: 'このカードを置ける場所がありません。' };
      let idx = index === undefined ? ops.autoIndex(board, type) : index;
      if (valid.indexOf(idx) < 0) idx = valid.reduce((b, v) => (Math.abs(v - idx) < Math.abs(b - idx) ? v : b), valid[0]);
      const slots = {}; SLOT_NAMES[type].forEach(s => { slots[s] = null; });
      const card = { uid: 'c' + (++board.next), type, slots, fixed: false, fixedSlots: [] };
      board.cards.splice(idx, 0, card);
      return { ok: true, index: idx, uid: card.uid };
    },
    moveCard(board, from, to) {
      const c = board.cards[from];
      if (!c || c.fixed) return { ok: false, msg: 'このカードは動かせません。' };
      const valid = ops.validIndexes(board, c.type, from);
      if (valid.indexOf(to) < 0) return { ok: false, msg: c.type === 'hat' ? '「はじめ」のカードは、いちばん上だけに置けます。' : 'そこには置けません。' };
      board.cards.splice(from, 1);
      board.cards.splice(to, 0, c);
      return { ok: true, index: to };
    },
    removeCard(board, idx) {
      const c = board.cards[idx];
      if (!c || c.fixed) return { ok: false, msg: 'このカードは外せません。' };
      board.cards.splice(idx, 1);
      return { ok: true };
    },
    fill(board, idx, slot, partId, parts) {
      const c = board.cards[idx], p = parts[partId];
      if (!c || !p) return { ok: false, msg: '' };
      if ((c.fixedSlots || []).indexOf(slot) >= 0) return { ok: false, msg: 'ここは変えられません。' };
      if (!ops.accepts(c.type, slot, p.kind)) return { ok: false, msg: `「${p.text}」は、ここ（${R.slotHint(c.type, slot)}）には入りません。` };
      c.slots[slot] = partId;
      return { ok: true };
    },
    clear(board, idx, slot) {
      const c = board.cards[idx];
      if (!c || (c.fixedSlots || []).indexOf(slot) >= 0) return { ok: false, msg: 'ここは変えられません。' };
      c.slots[slot] = null;
      return { ok: true };
    },
    snapshot(board) { return { cards: board.cards.map(c => ({ type: c.type, slots: { ...c.slots }, fixed: c.fixed, fixedSlots: c.fixedSlots.slice() })) }; },
    // 一番近い境目（ys: 各カードの上端と最後のカードの下端の y、valid: 置ける位置）
    nearestIndex(ys, y, valid) {
      let best = null;
      for (const i of valid) { const d = Math.abs((ys[i] !== undefined ? ys[i] : ys[ys.length - 1]) - y); if (!best || d < best.d) best = { d, i }; }
      return best ? best.i : -1;
    }
  };

  /* ================= 画面（DOM） ================= */
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const TB_GROUP_LABEL = { cards: 'カード', tri: '三角形', el: '辺・角', rf: '比', rp: '結論の比', reason: '根拠', cond: '条件', creason: '結論の根拠' };
  const groupOf = kind => ({ side: 'el', angle: 'el', value: 'el' })[kind] || kind;

  class BoardUI {
    constructor(opt) {
      this.problem = opt.problem;
      this.parts = opt.problem.parts;
      this.ws = opt.wsEl; this.tb = opt.tbEl; this.status = opt.statusEl;
      this.onChange = opt.onChange || (() => {});
      this.board = ops.init(opt.problem.board.cards);
      this.held = null;      // { part: id } | null
      this.sel = null;       // { uid, slot } | null
      this.locked = false;
      this.drag = null;
      this.errorCards = new Set(); // 判定のあと、まちがいのあるカードの番号
      this.blankFlags = null;      // 空欄のまま決定したときに目立たせる穴 [{card, slot}]
      this.suppressAt = { x: 0, y: 0 };
      this.suppressUntil = 0;   // ドラッグを離した直後の click だけを無視する（時計で判断。タイマーに頼らない）
      this.bind();
      this.render();
      this.say(this.board.cards.length ? '' : 'パーツ置き場のカードを、押すかドラッグして置こう。');
    }
    destroy() {
      window.removeEventListener('pointermove', this._move);
      window.removeEventListener('pointerup', this._up);
      window.removeEventListener('pointercancel', this._cancel);
      document.removeEventListener('keydown', this._esc);
      document.removeEventListener('touchmove', this._touchmove);
      this.endDrag();
    }
    // warn: 入らなかった・足りないなどの注意のときだけ true（色を変える）
    say(msg, warn) {
      if (!this.status) return;
      this.status.textContent = msg || '';
      this.status.classList.toggle('warn', !!(msg && warn));
    }
    setLocked(v) { this.locked = v; this.held = null; this.sel = null; this.render(); }
    // 判定のあと、まちがいのあるカードに印を付ける
    showErrors(cardIndexes) { this.errorCards = new Set(cardIndexes || []); this.render(); }
    // 空欄のまま決定したとき、空いている穴を目立たせ、最初の穴を見える位置へ動かす
    flagBlanks(blanks) {
      this.blankFlags = (blanks || []).filter(b => b.card >= 0);
      this.render();
      const first = this.ws.querySelector('.slot.blank-flag');
      if (first) { first.scrollIntoView(scrollOpt('center')); first.focus({ preventScroll: true }); }
    }
    fitsPart(id) { if (!this.sel) return false; const c = this.board.cards[this.cardIndex(this.sel.uid)]; return !!(c && ops.accepts(c.type, this.sel.slot, this.parts[id].kind)); }
    snapshot() { return ops.snapshot(this.board); }
    cardIndex(uid) { return this.board.cards.findIndex(c => c.uid === uid); }

    /* ---------- 描画 ---------- */
    render() {
      const keep = document.activeElement && document.activeElement.dataset ? document.activeElement.dataset.focus : null;
      this.renderWorkspace();
      this.renderToolbox();
      if (keep) { const el = document.querySelector(`[data-focus="${CSS.escape(keep)}"]`); if (el && !el.disabled) el.focus({ preventScroll: true }); }
    }
    // suffix: 固定の穴の文の最後に付ける読点（「、」）。最後の1文字と一緒に折れないまとまりにする
    slotHtml(card, s, suffix) {
      const id = card.slots[s], p = id ? this.parts[id] : null;
      const fixed = (card.fixedSlots || []).indexOf(s) >= 0;
      const sel = this.sel && this.sel.uid === card.uid && this.sel.slot === s;
      const hint = R.slotHint(card.type, s);
      const ci = this.cardIndex(card.uid);
      const fits = !fixed && this.held && ops.accepts(card.type, s, this.parts[this.held.part].kind);
      const blank = !p && this.blankFlags && this.blankFlags.some(b => b.card === ci && b.slot === s);
      const cls = ['slot', p ? 'filled' : 'empty', fixed ? 'fixed' : '', sel ? 'selected' : '', fits ? 'fits' : '', blank ? 'blank-flag' : '', p && p.kind === 'reason' || p && p.kind === 'cond' || p && p.kind === 'creason' ? 'long' : ''].filter(Boolean).join(' ');
      const label = p ? `${hint}：${p.text}${fixed ? '' : '（もう一度押すと外れます）'}` : `${hint}の穴（空き）`;
      if (fixed) {
        const t = p ? p.text : '';
        // 穴の中の文はふつうに折れる。読点は最後の文字とだけ nowrap でつなぐ（行の頭に来ない・はみ出さない）
        const body = suffix && t ? `${esc(t.slice(0, -1))}<span class="nw">${esc(t.slice(-1) + suffix)}</span>` : esc(t + (suffix || ''));
        return `<span class="${cls}" data-uid="${card.uid}" data-slot="${s}">${body}</span>`;
      }
      return `<button type="button" class="${cls}" data-uid="${card.uid}" data-slot="${s}" data-focus="s-${card.uid}-${s}" aria-label="${esc(label)}" ${p ? 'data-drag="slot"' : ''} ${this.locked ? 'disabled' : ''}>${p ? esc(p.text) : `<span class="ph">${esc(hint)}</span>`}</button>`;
    }
    cardBody(card) {
      // 読点「、」が行の頭に来ないようにする。
      // - 固定の穴（文字だけ）: 読点を穴の文の最後の文字とつなげる（穴の中の文は折れる）
      // - 押せる穴（ボタン）: 穴と読点を横並びのまとまり（slot-punct）にし、穴の中の文は折れる。読点は穴の下の端にそろえる
      const toks = R.cardPattern(card.type, this.problem.relation);
      const out = [];
      for (let i = 0; i < toks.length; i++) {
        const m = /^\{(\w+)\}$/.exec(toks[i]);
        const punct = m && /^、/.test(toks[i + 1] || '') ? toks[i + 1] : null;
        if (!m) { out.push(`<span class="txt">${esc(toks[i])}</span>`); continue; }
        const fixed = (card.fixedSlots || []).indexOf(m[1]) >= 0 && card.slots[m[1]];
        if (punct && fixed) { out.push(this.slotHtml(card, m[1], punct)); i++; continue; }
        if (punct) { out.push(`<span class="slot-punct">${this.slotHtml(card, m[1])}<span class="txt">${esc(punct)}</span></span>`); i++; continue; }
        out.push(this.slotHtml(card, m[1]));
      }
      return out.join('');
    }
    renderWorkspace() {
      const cards = this.board.cards;
      if (!cards.length) { this.ws.innerHTML = '<p class="ws-empty">ここにカードを置こう。<br>右のパーツ置き場からカードを選ぶか、ドラッグしてね。</p>'; return; }
      this.ws.innerHTML = `<ol class="ws-list" aria-label="証明のカード">${cards.map((c, i) => `<li class="pcard pcard-${c.type}${c.fixed ? ' fixed' : ''}${this.errorCards.has(i) ? ' has-error' : ''}" data-uid="${c.uid}">`
        + (this.errorCards.has(i) ? '<span class="pc-err" role="img" aria-label="まちがいがあるカード">×</span>' : '')
        + (c.fixed || this.locked ? '<span class="pc-grip-off" aria-hidden="true"></span>' : `<button type="button" class="pc-handle" data-uid="${c.uid}" data-drag="card" data-focus="h-${c.uid}" aria-label="${R.CARD_LABEL[c.type]}のカード（${i + 1}枚目）を動かす。上下の矢印キーで動かせます">⋮⋮</button>`)
        + `<span class="pc-tag" aria-hidden="true">${R.CARD_LABEL[c.type]}</span><div class="pc-body">${this.cardBody(c)}</div>`
        + (c.fixed || this.locked ? '' : `<button type="button" class="pc-remove" data-uid="${c.uid}" data-focus="x-${c.uid}" aria-label="${R.CARD_LABEL[c.type]}のカード（${i + 1}枚目）を外す">×</button>`)
        + '</li>').join('')}</ol>`;
    }
    renderToolbox() {
      const tb = this.problem.toolbox;
      let html = '';
      if (tb.cards.length) {
        html += `<section class="tb-group"><h3>${TB_GROUP_LABEL.cards}</h3><div class="tb-items">`
          + tb.cards.map(t => {
            const full = !ops.canAdd(this.board, t);
            const preview = R.cardPattern(t, this.problem.relation).map(tok => (/^\{/.test(tok) ? `<i class="mini-slot">${esc(R.slotHint(t, tok.slice(1, -1)))}</i>` : `<span>${esc(tok.trim())}</span>`)).join('');
            return `<button type="button" class="tb-card pcard-${t}" data-card="${t}" data-drag="tbcard" data-focus="tc-${t}" ${this.locked || full ? 'disabled' : ''} aria-label="${R.CARD_LABEL[t]}のカードを置く${full ? '（もう置いてあります）' : ''}"><span class="pc-tag">${R.CARD_LABEL[t]}</span><span class="tb-preview">${preview}</span></button>`;
          }).join('') + '</div></section>';
      }
      const groups = {};
      tb.parts.forEach(id => { const g = groupOf(this.parts[id].kind); (groups[g] = groups[g] || []).push(id); });
      for (const g of ['tri', 'el', 'rf', 'rp', 'reason', 'cond', 'creason']) {
        if (!groups[g]) continue;
        html += `<section class="tb-group"><h3>${TB_GROUP_LABEL[g]}</h3><div class="tb-items${['reason', 'cond', 'creason'].indexOf(g) >= 0 ? ' long' : ''}">`
          + groups[g].map(id => {
            const p = this.parts[id], held = this.held && this.held.part === id;
            const fit = this.sel ? (this.fitsPart(id) ? ' fits' : ' unfit') : '';
            return `<button type="button" class="part part-${groupOf(p.kind)}${held ? ' held' : ''}${fit}" data-part="${esc(id)}" data-drag="part" data-focus="p-${esc(id)}" aria-pressed="${held}" ${this.locked ? 'disabled' : ''}>${esc(p.text)}</button>`;
          }).join('') + '</div></section>';
      }
      this.tb.innerHTML = html;
    }

    /* ---------- 操作 ---------- */
    changed() { this.blankFlags = null; this.render(); this.onChange(this.snapshot()); }
    tapPart(id) {
      if (this.locked) return;
      const p = this.parts[id];
      if (this.sel) {
        const idx = this.cardIndex(this.sel.uid);
        const r = ops.fill(this.board, idx, this.sel.slot, id, this.parts);
        if (!r.ok) { this.say(r.msg, true); return; }
        const focusKey = `s-${this.sel.uid}-${this.sel.slot}`;
        this.sel = null; this.held = null;
        this.say(`「${p.text}」を入れました。`);
        this.changed();
        const el = document.querySelector(`[data-focus="${CSS.escape(focusKey)}"]`);
        if (el) { el.focus({ preventScroll: true }); if (narrowScreen()) el.scrollIntoView(scrollOpt('center')); }
        return;
      }
      if (this.held && this.held.part === id) { this.held = null; this.say('選ぶのをやめました。'); this.render(); return; }
      this.held = { part: id };
      this.say(`「${p.text}」を持っています。入れたい穴を押そう（Esc でやめる）。`);
      this.render();
    }
    tapSlot(uid, slot, viaKey) {
      if (this.locked) return;
      const idx = this.cardIndex(uid), card = this.board.cards[idx];
      if (!card) return;
      if (this.held) {
        const p = this.parts[this.held.part];
        const r = ops.fill(this.board, idx, slot, this.held.part, this.parts);
        if (!r.ok) { this.say(r.msg, true); return; }
        this.say(`「${p.text}」を入れました。続けて同じパーツを入れるときは、もう一度パーツを押そう。`);
        this.held = null; this.sel = null;
        this.changed();
        return;
      }
      if (this.sel && this.sel.uid === uid && this.sel.slot === slot) {
        if (card.slots[slot]) { ops.clear(this.board, idx, slot); this.sel = null; this.say('パーツを外しました。'); this.changed(); return; }
        this.sel = null; this.say(''); this.render(); return;
      }
      this.sel = { uid, slot };
      this.say(card.slots[slot] ? 'この穴を選びました。パーツを押すと入れかえ、もう一度押すと外れます。' : `この穴（${R.slotHint(card.type, slot)}）を選びました。入れるパーツを押そう。`);
      this.render();
      // キーボードなら合うパーツへ、狭い画面ならパーツ置き場へ動く（入れたら穴へ戻る）
      const fit = this.tb.querySelector('.part.fits');
      if (viaKey && fit) fit.focus();
      else if (narrowScreen() && this.tb.scrollIntoView) (fit || this.tb).scrollIntoView(scrollOpt('center'));
    }
    // 新しく置いたカードの、最初の空き穴（なければつまみ）へフォーカスを移す
    focusCard(uid) {
      const li = this.ws.querySelector(`.pcard[data-uid="${CSS.escape(uid)}"]`);
      if (!li) return;
      const el = li.querySelector('button.slot.empty') || li.querySelector('button.slot') || li.querySelector('.pc-handle');
      if (el) el.focus({ preventScroll: true });
      if (li.scrollIntoView) li.scrollIntoView({ block: 'nearest' });
    }
    // ワークスペースとパーツ置き場のあいだを、キー1つで行き来する
    focusToolbox() { const b = this.tb.querySelector('.part.fits:not(:disabled)') || this.tb.querySelector('button:not(:disabled)'); if (b) b.focus(); return !!b; }
    focusWorkspace() {
      const b = (this.sel && this.ws.querySelector(`[data-focus="${CSS.escape(`s-${this.sel.uid}-${this.sel.slot}`)}"]`)) || this.ws.querySelector('button.slot.empty') || this.ws.querySelector('button:not(:disabled)');
      if (b) b.focus(); return !!b;
    }
    tapCard(type) {
      if (this.locked) return;
      const r = ops.addCard(this.board, type);
      if (!r.ok) { this.say(r.msg, true); return; }
      this.say(`${R.CARD_LABEL[type]}のカードを${r.index + 1}枚目に置きました。`);
      this.changed();
      this.focusCard(r.uid);
    }
    remove(uid) {
      const r = ops.removeCard(this.board, this.cardIndex(uid));
      if (!r.ok) { this.say(r.msg, true); return; }
      this.sel = null;
      this.say('カードを外しました。');
      this.changed();
    }
    moveBy(uid, d) {
      const from = this.cardIndex(uid), c = this.board.cards[from];
      const valid = ops.validIndexes(this.board, c.type, from);
      const cur = from;
      const cands = valid.filter(v => (d < 0 ? v < cur : v > cur));
      if (!cands.length) { this.say(c.type === 'hat' ? HAT_STAY_MSG : 'これ以上は動かせません。', true); return; }
      const to = d < 0 ? Math.max(...cands) : Math.min(...cands);
      const r = ops.moveCard(this.board, from, to);
      if (!r.ok) { this.say(r.msg, true); return; }
      this.say(`${R.CARD_LABEL[c.type]}のカードを${to + 1}枚目へ動かしました。`);
      this.changed();
      const h = document.querySelector(`[data-focus="h-${CSS.escape(uid)}"]`); if (h) h.focus({ preventScroll: false });
    }

    /* ---------- イベント ---------- */
    bind() {
      const clickRoot = e => {
        // ドラッグを離した場所で起きる click だけを無視する（別の場所のタップは通す）
        if (Date.now() < this.suppressUntil && Math.hypot(e.clientX - this.suppressAt.x, e.clientY - this.suppressAt.y) <= DRAG_START_PX) { this.suppressUntil = 0; e.preventDefault(); e.stopPropagation(); return; }
        const t = e.target.closest('button');
        if (!t || t.disabled || this.locked) return;
        if (t.dataset.part) this.tapPart(t.dataset.part);
        else if (t.dataset.card) this.tapCard(t.dataset.card);
        else if (t.classList.contains('slot')) this.tapSlot(t.dataset.uid, t.dataset.slot, e.detail === 0);
        else if (t.classList.contains('pc-remove')) this.remove(t.dataset.uid);
        else if (t.classList.contains('pc-handle')) { const c = this.board.cards[this.cardIndex(t.dataset.uid)]; this.say(c && c.type === 'hat' ? HAT_STAY_MSG : 'つまみをドラッグするか、上下の矢印キーで動かせます。'); }
      };
      this.ws.addEventListener('click', clickRoot);
      this.tb.addEventListener('click', clickRoot);
      const noMod = e => !e.ctrlKey && !e.metaKey && !e.altKey;
      this.ws.addEventListener('keydown', e => {
        const t = e.target;
        if ((e.key === 'p' || e.key === 'P') && noMod(e) && !this.locked) { if (this.focusToolbox()) e.preventDefault(); return; }
        if (t.classList.contains('pc-handle') && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) { e.preventDefault(); this.moveBy(t.dataset.uid, e.key === 'ArrowUp' ? -1 : 1); }
        if (t.classList.contains('slot') && (e.key === 'Delete' || e.key === 'Backspace')) {
          e.preventDefault();
          const idx = this.cardIndex(t.dataset.uid);
          if (ops.clear(this.board, idx, t.dataset.slot).ok) { this.sel = null; this.say('パーツを外しました。'); this.changed(); }
        }
      });
      this.tb.addEventListener('keydown', e => {
        if ((e.key === 'w' || e.key === 'W') && noMod(e)) { if (this.focusWorkspace()) e.preventDefault(); return; }
        if (['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp'].indexOf(e.key) < 0) return;
        const items = [...this.tb.querySelectorAll('button:not(:disabled)')];
        const i = items.indexOf(document.activeElement);
        if (i < 0) return;
        e.preventDefault();
        const j = (e.key === 'ArrowRight' || e.key === 'ArrowDown') ? Math.min(items.length - 1, i + 1) : Math.max(0, i - 1);
        items[j].focus();
      });
      this._esc = e => {
        if (e.key !== 'Escape' || (root.AppModal && root.AppModal.isOpen && root.AppModal.isOpen())) return;
        if (this.drag && this.drag.active) { this.endDrag(); this.say('ドラッグをやめました。'); return; }
        if (this.held || this.sel) { this.held = null; this.sel = null; this.say('選ぶのをやめました。'); this.render(); }
      };
      document.addEventListener('keydown', this._esc);
      const down = e => {
        if (this.locked || e.button > 0) return;
        const src = e.target.closest('[data-drag]');
        if (!src || src.disabled) return;
        if (this.drag) this.endDrag();
        const d = { src, kind: src.dataset.drag, x: e.clientX, y: e.clientY, active: false, id: e.pointerId };
        // タッチ: つまみ以外は、横に動かすか長押しでドラッグ（縦になでるとスクロール）
        d.touch = e.pointerType === 'touch' && d.kind !== 'card';
        if (d.touch) d.timer = setTimeout(() => {
          if (this.drag !== d || d.active) return;
          d.armed = true; src.classList.add('press-armed');
          try { if (navigator.vibrate) navigator.vibrate(10); } catch (err) { /* 使えない端末 */ }
        }, LONG_PRESS_MS);
        this.drag = d;
      };
      // 長押しのあとやドラッグ中は、ページのスクロールを止める（pan-y の要素でも指に付いてくるように）
      this._touchmove = e => { const d = this.drag; if (d && (d.armed || d.active)) e.preventDefault(); };
      document.addEventListener('touchmove', this._touchmove, { passive: false });
      const noMenu = e => { if (e.target.closest && e.target.closest('[data-drag]')) e.preventDefault(); };
      this.ws.addEventListener('contextmenu', noMenu);
      this.tb.addEventListener('contextmenu', noMenu);
      this.ws.addEventListener('pointerdown', down);
      this.tb.addEventListener('pointerdown', down);
      this._move = e => this.onMove(e);
      this._up = e => this.onUp(e);
      this._cancel = () => this.endDrag();
      window.addEventListener('pointermove', this._move);
      window.addEventListener('pointerup', this._up);
      window.addEventListener('pointercancel', this._cancel);
    }
    dragInfo() {
      const d = this.drag, s = d.src;
      if (d.kind === 'part') return { part: s.dataset.part, text: this.parts[s.dataset.part].text };
      if (d.kind === 'slot') { const c = this.board.cards[this.cardIndex(s.dataset.uid)]; const id = c.slots[s.dataset.slot]; return { part: id, text: this.parts[id].text, fromUid: s.dataset.uid, fromSlot: s.dataset.slot }; }
      if (d.kind === 'tbcard') return { cardType: s.dataset.card, text: R.CARD_LABEL[s.dataset.card] + 'のカード' };
      const c = this.board.cards[this.cardIndex(s.dataset.uid)];
      return { cardType: c.type, moveUid: c.uid, text: R.CARD_LABEL[c.type] + 'のカード' };
    }
    onMove(e) {
      const d = this.drag;
      if (!d || e.pointerId !== d.id) return;
      if (!d.active) {
        const dx = e.clientX - d.x, dy = e.clientY - d.y;
        if (Math.hypot(dx, dy) < DRAG_START_PX) return;
        // タッチで長押しせずに縦へ動かしたら、スクロールにまかせる
        if (d.touch && !d.armed && Math.abs(dx) <= Math.abs(dy)) { this.endDrag(); return; }
        d.active = true;
        d.info = this.dragInfo();
        d.ghost = document.createElement('div');
        d.ghost.className = 'drag-ghost' + (d.info.cardType ? ' ghost-card pcard-' + d.info.cardType : '');
        d.ghost.textContent = d.info.text;
        d.ghost.setAttribute('aria-hidden', 'true');
        document.body.append(d.ghost);
        document.documentElement.classList.add('dragging');
      }
      e.preventDefault();
      d.ghost.style.transform = `translate(${e.clientX + 10}px, ${e.clientY + 10}px)`;
      d.last = { x: e.clientX, y: e.clientY };
      this.updateTarget(e.clientX, e.clientY);
      this.startAutoScroll();
    }
    updateTarget(x, y) {
      const d = this.drag;
      if (!d || !d.active) return;
      this.clearDropMarks();
      if (d.info.part) {
        const slot = this.findSlot(x, y, this.parts[d.info.part].kind);
        d.target = slot;
        if (slot) slot.el.classList.add('drop-target');
      } else {
        const t = this.findCardIndex(x, y, d.info);
        d.target = t;
        if (t) this.showIndicator(t.index);
      }
    }
    // ドラッグ中、ワークスペース・置き場・画面の上下の端に近づいたら、その向きへスクロールする
    startAutoScroll() {
      if (this.autoScrolling || typeof requestAnimationFrame !== 'function') return;
      this.autoScrolling = true;
      const speed = dist => Math.ceil(EDGE_SPEED * (1 - Math.max(0, dist) / EDGE_PX));
      const tick = () => {
        const d = this.drag;
        if (!d || !d.active || !d.last) { this.autoScrolling = false; return; }
        const { x, y } = d.last;
        let moved = false;
        for (const box of [this.ws, this.tb]) {
          const r = box.getBoundingClientRect();
          if (x < r.left || x > r.right || box.scrollHeight <= box.clientHeight + 1) continue;
          if (y > r.top - EDGE_PX && y < r.top + EDGE_PX && box.scrollTop > 0) { box.scrollTop -= speed(y - r.top); moved = true; }
          else if (y < r.bottom + EDGE_PX && y > r.bottom - EDGE_PX && box.scrollTop + box.clientHeight < box.scrollHeight) { box.scrollTop += speed(r.bottom - y); moved = true; }
        }
        const se = document.scrollingElement;
        if (!moved && se && se.scrollHeight > root.innerHeight + 1) {
          if (y < EDGE_PX && se.scrollTop > 0) { root.scrollBy(0, -speed(y)); moved = true; }
          else if (y > root.innerHeight - EDGE_PX) { root.scrollBy(0, speed(root.innerHeight - y)); moved = true; }
        }
        if (moved) this.updateTarget(x, y);
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    }
    onUp(e) {
      const d = this.drag;
      if (!d || e.pointerId !== d.id) return;
      if (!d.active) { this.drag = null; return; } // ただのタップ（click で処理）
      this.suppressUntil = Date.now() + SUPPRESS_CLICK_MS;
      this.suppressAt = { x: e.clientX, y: e.clientY };
      const info = d.info, target = d.target;
      this.endDrag();
      if (info.part) {
        if (target) {
          const idx = this.cardIndex(target.uid);
          const r = ops.fill(this.board, idx, target.slot, info.part, this.parts);
          if (!r.ok) { this.say(r.msg, true); return; }
          if (info.fromUid && !(info.fromUid === target.uid && info.fromSlot === target.slot)) ops.clear(this.board, this.cardIndex(info.fromUid), info.fromSlot);
          this.say(`「${info.text}」を入れました。`);
          this.held = null; this.sel = null;
          this.changed();
        } else if (info.fromUid) {
          ops.clear(this.board, this.cardIndex(info.fromUid), info.fromSlot);
          this.say('パーツを外しました。');
          this.changed();
        } else this.say('穴の上で離すと入ります。', true);
        return;
      }
      if (!target) { this.say(info.moveUid ? '' : 'ワークスペースの中で離すと置けます。', !info.moveUid); return; }
      if (info.moveUid) {
        const from = this.cardIndex(info.moveUid);
        // 同じ場所に戻っただけのときは「動かしました」と言わない（「はじめ」は動かせないことを伝える）
        if (target.index === from) { this.say(info.cardType === 'hat' ? HAT_STAY_MSG : '', info.cardType === 'hat'); return; }
        const r = ops.moveCard(this.board, from, target.index);
        if (!r.ok) this.say(r.msg, true); else { this.say(`${info.text}を${target.index + 1}枚目へ動かしました。`); this.changed(); }
      } else {
        const r = ops.addCard(this.board, info.cardType, target.index);
        if (!r.ok) this.say(r.msg, true); else { this.say(`${info.text}を${r.index + 1}枚目に置きました。`); this.changed(); this.focusCard(r.uid); }
      }
    }
    endDrag() {
      const d = this.drag;
      if (d && d.ghost) d.ghost.remove();
      if (d && d.timer) clearTimeout(d.timer);
      if (d && d.src) d.src.classList.remove('press-armed');
      this.clearDropMarks();
      document.documentElement.classList.remove('dragging');
      this.drag = null;
    }
    clearDropMarks() {
      document.querySelectorAll('.drop-target').forEach(x => x.classList.remove('drop-target'));
      const ind = this.ws.querySelector('.drop-indicator'); if (ind) ind.remove();
    }
    findSlot(x, y, kind) {
      const slots = [...this.ws.querySelectorAll('button.slot')].filter(el => {
        const c = this.board.cards[this.cardIndex(el.dataset.uid)];
        return c && ops.accepts(c.type, el.dataset.slot, kind);
      });
      let best = null;
      for (const el of slots) {
        const r = el.getBoundingClientRect();
        const dx = Math.max(r.left - x, 0, x - r.right), dy = Math.max(r.top - y, 0, y - r.bottom), dd = Math.hypot(dx, dy);
        if (dd <= SNAP_PX && (!best || dd < best.d)) best = { d: dd, el, uid: el.dataset.uid, slot: el.dataset.slot };
      }
      return best;
    }
    findCardIndex(x, y, info) {
      const wr = this.ws.getBoundingClientRect();
      if (x < wr.left - SNAP_PX || x > wr.right + SNAP_PX || y < wr.top - SNAP_PX || y > wr.bottom + SNAP_PX) return null;
      const moving = info.moveUid ? this.cardIndex(info.moveUid) : -1;
      const lis = [...this.ws.querySelectorAll('.pcard')].filter((li, i) => i !== moving);
      const ys = lis.map(li => li.getBoundingClientRect().top);
      ys.push(lis.length ? lis[lis.length - 1].getBoundingClientRect().bottom : wr.top + 20);
      const valid = ops.validIndexes(this.board, info.cardType, moving);
      if (!valid.length) return null;
      const idx = ops.nearestIndex(ys, y, valid);
      return idx < 0 ? null : { index: idx, moving };
    }
    showIndicator(index) {
      const list = this.ws.querySelector('.ws-list');
      const ind = document.createElement('li');
      ind.className = 'drop-indicator';
      ind.setAttribute('aria-hidden', 'true');
      if (!list) { this.ws.prepend(ind); return; }
      const moving = this.drag && this.drag.info.moveUid ? this.cardIndex(this.drag.info.moveUid) : -1;
      const lis = [...list.children].filter((li, i) => i !== moving && li.classList.contains('pcard'));
      if (index < lis.length) list.insertBefore(ind, lis[index]); else list.append(ind);
    }
  }

  const api = { ops, BoardUI, LIMIT, SLOT_NAMES, HAT_STAY_MSG, LONG_PRESS_MS };
  root.ProofBoard = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
