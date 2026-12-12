/*
 * main.js — 画面（HOME・QUESTION・RESULT）と状態
 *
 * 前半の core は DOM を使わない（保存・得点・復習の決まり。node のテストから呼ぶ）。
 * 後半の画面は document があるときだけ動く。
 */
(function (root) {
  'use strict';
  const Q = root.ProofQuestions || (typeof require === 'function' ? require('./questions.js') : null);
  const J = root.ProofJudge || (typeof require === 'function' ? require('./domain-judge.js') : null);

  const TOTAL_TASKS = 5;
  const POINTS_PER_TASK = 2;
  const TOTAL = TOTAL_TASKS * POINTS_PER_TASK; // 10点
  const CLEAR_SCORE = 9;                      // 10点中9点以上でクリア（SPEC 2章）
  const HISTORY_MAX = 20;
  const NEXT_GUARD_MS = 500;
  const ERR_SHOW = 3; // 判定欄に最初から出す一言の数
  const KEYS = { course: `nyushi-series:v2:course:${Q.COURSE_ID}`, history: `nyushi-series:v2:history:${Q.COURSE_ID}` };

  /* ================= 判定のあとの × の印（DOM なし。判定・得点・一言は変えない） ================= */
  const FACTS_MISSING_RE = /必要な事実が、まだそろっていません/; // 条件の × のうち「事実がそろっていない」だけが理由のもの
  const SIDES_REVERSED_RE = /左右が/;                            // 左右逆の指摘（等式・比・≡/∽ の式・「はじめ」）
  // result: judge の結果、cards: 決定した盤面のカード。× を付けるカードの番号を返す
  function errorMarks(result, cards) {
    const list = (cards || []);
    const errs = ((result && result.errors) || []).filter(e => typeof e.card === 'number' && e.card >= 0 && e.card < list.length);
    const isFact = i => list[i] && (list[i].type === 'eq' || list[i].type === 'ratio');
    const factHasError = errs.some(e => isFact(e.card));
    const marks = new Set();
    for (const e of errs) {
      // (a) 等式・比のカードに × があるあいだは、「事実がそろっていない」だけが理由の条件の × は付けない
      if (factHasError && list[e.card].type === 'cond' && FACTS_MISSING_RE.test(e.text)) continue;
      marks.add(e.card);
    }
    // (b) 左右逆の指摘が出たら、「はじめ」のカードにも × を付ける
    if (((result && result.errors) || []).some(e => SIDES_REVERSED_RE.test(e.text))) {
      const h = list.findIndex(c => c.type === 'hat');
      if (h >= 0) marks.add(h);
    }
    // 生徒が直せないカード（どの穴も固定）には × を付けない
    const locked = c => { const names = Object.keys((c && c.slots) || {}); const fs = (c && c.fixedSlots) || []; return names.length > 0 && names.every(n => fs.indexOf(n) >= 0); };
    return [...marks].filter(i => !locked(list[i])).sort((a, b) => a - b);
  }

  /* ================= core（DOM なし） ================= */
  function createStore(storageGetter) {
    const memory = new Map();
    const ls = () => { try { return storageGetter(); } catch { return null; } };
    return {
      get(k) { try { const s = ls(); if (!s) throw 0; const v = s.getItem(k); return v === null && memory.has(k) ? memory.get(k) : v; } catch { return memory.has(k) ? memory.get(k) : null; } },
      set(k, v) { try { const s = ls(); if (!s) throw 0; s.setItem(k, v); memory.delete(k); } catch { memory.set(k, v); } },
      del(k) { try { const s = ls(); if (s) s.removeItem(k); } catch { /* 使えない環境 */ } memory.delete(k); }
    };
  }
  function makeCore(store) {
    const readJSON = (key, fallback) => {
      try { const v = JSON.parse(store.get(key)); return v && v.schemaVersion === Q.SCHEMA_VERSION && v.rngVersion === Q.RNG_VERSION ? v : fallback; } catch { return fallback; }
    };
    const fresh = () => ({ schemaVersion: Q.SCHEMA_VERSION, rngVersion: Q.RNG_VERSION, highest: 0, failed: [] });
    const core = {
      courseData: () => readJSON(KEYS.course, fresh()),
      historyItems() { const h = readJSON(KEYS.history, null); return h && Array.isArray(h.items) ? h.items.filter(x => x && typeof x === 'object').slice(0, HISTORY_MAX) : []; },
      saveCourse(patch) { store.set(KEYS.course, JSON.stringify({ ...core.courseData(), ...patch, schemaVersion: Q.SCHEMA_VERSION, rngVersion: Q.RNG_VERSION })); },
      addHistory(score, status, when) {
        const items = [{ when: when || new Date().toLocaleString('ja-JP'), score, total: TOTAL, status }, ...core.historyItems()].slice(0, HISTORY_MAX);
        store.set(KEYS.history, JSON.stringify({ schemaVersion: Q.SCHEMA_VERSION, rngVersion: Q.RNG_VERSION, items }));
      },
      clearAll() { store.del(KEYS.course); store.del(KEYS.history); },
      /* ---- セッション ---- */
      newSession(mode, seed, slots) {
        return { screen: 'QUESTION', mode, seed: seed >>> 0, qs: Q.makeSession(seed >>> 0, mode, slots), i: 0, answers: [], hints: 0, locked: false };
      },
      // 決定: judge の結果を記録する。空欄（INCOMPLETE）は記録しない・消費しない
      submit(s, board) {
        if (s.locked) return null;
        const q = s.qs[s.i];
        let r;
        try { r = J.judge(q, board); } catch (e) { r = { status: 'INCOMPLETE', message: '読み取れませんでした。もう一度決定しよう。', points: [0, 0], score: 0, errors: [], notes: [], views: [], viewLabels: [] }; }
        if (r.status === 'INCOMPLETE') return r;
        s.locked = true;
        s.answers.push({ task: q.task, templateId: q.templateId, seed: q.questionSeed, fingerprint: q.fingerprint, status: r.status, points: r.points, score: r.score, result: r, board, hints: s.hints });
        return r;
      },
      giveUp(s, board) {
        if (s.locked) return null;
        const q = s.qs[s.i];
        s.locked = true;
        s.hints = 3;
        const r = { status: 'GIVE_UP', points: [0, 0], score: 0, errors: [], notes: [], views: [], viewLabels: [], independentEligible: false, independentCorrect: false };
        s.answers.push({ task: q.task, templateId: q.templateId, seed: q.questionSeed, fingerprint: q.fingerprint, status: 'GIVE_UP', points: [0, 0], score: 0, result: r, board, hints: 3 });
        return r;
      },
      next(s) {
        if (!s.locked) return s.screen;
        s.i++; s.locked = false; s.hints = 0;
        if (s.i >= s.qs.length) s.screen = 'RESULT';
        return s.screen;
      },
      score: s => s.answers.reduce((a, x) => a + x.score, 0),
      failures: s => s.answers.filter(a => a.score < POINTS_PER_TASK),
      // 復習は同じ型・同じ課題で、元の問題とは別の頂点名の組にする（SPEC 8章）
      reviewSlots: s => s.answers.map((a, i) => ({ a, q: s.qs[i] })).filter(x => x.a.score < POINTS_PER_TASK)
        .map(({ a, q }) => ({ task: a.task, templateId: a.templateId, avoidAlphabet: q && q.params ? q.params.alphabet : undefined })),
      // 結果: 通常だけ保存する（復習は得点・最高・履歴・クリアに入れない）
      finish(s) {
        const score = core.score(s);
        if (s.mode === 'normal') {
          const clear = score >= CLEAR_SCORE;
          core.saveCourse({ highest: Math.max(core.courseData().highest || 0, score), failed: core.failures(s).map(a => ({ templateId: a.templateId, task: a.task, seed: a.seed })) });
          core.addHistory(score, clear ? 'clear' : 'challenging');
          return { score, clear, total: TOTAL };
        }
        return { score, clear: false, total: s.qs.length * POINTS_PER_TASK, review: true };
      },
      interrupt(s) { if (s.mode === 'normal') core.addHistory(core.score(s), 'interrupted'); }
    };
    return core;
  }

  const api = { KEYS, TOTAL, CLEAR_SCORE, HISTORY_MAX, createStore, makeCore, errorMarks };
  root.ProofApp = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (typeof document === 'undefined' || !document.querySelector) return;

  /* ================= 画面 ================= */
  const R = root.ProofRenderer, B = root.ProofBoard;
  const app = document.querySelector('#app');
  if (!app) return;
  const core = makeCore(createStore(() => root.localStorage));
  let state = { screen: 'HOME' };
  let board = null;
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const modalOpen = () => !!(root.AppModal && root.AppModal.isOpen && root.AppModal.isOpen());
  const POINT_LABELS = {
    1: ['三角形の組と頂点の順', '合同・相似の条件'],
    2: ['等式の対応・並び', '根拠・条件・結論'],
    3: ['三角形・等式の空欄', '根拠・条件・結論の空欄'],
    4: ['宣言・等式の対応・並び・≡の式', '根拠・条件・結論'],
    5: ['宣言・等式の対応・並び・∽の式', '根拠・条件・比の結論']
  };
  const CLEAR_MESSAGES = ['クリア！ 対応する頂点をそろえて、根拠から結論まで組み立てられたね。', 'クリア！ 合同も相似も、条件をきちんと選べたね。', 'クリア！ この調子で入試本番の証明も落ち着いていこう。'];

  function confetti(big) {
    if (root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const layer = document.createElement('div');
    layer.className = 'confetti'; layer.setAttribute('aria-hidden', 'true');
    const colors = ['#9a3412', '#f59e0b', '#2563eb', '#0f766e'];
    const n = big ? 80 : 24;
    for (let i = 0; i < n; i++) {
      const p = document.createElement('i');
      p.style.left = `${(i * 37) % 100}%`; p.style.background = colors[i % colors.length];
      p.style.animationDelay = `${(i % 10) * 60}ms`; p.style.setProperty('--drift', `${((i * 53) % 120) - 60}px`);
      layer.append(p);
    }
    document.body.append(layer);
    setTimeout(() => layer.remove(), 2600);
  }

  /* ---------- HOME（高校入試対策シリーズ共通スタート画面） ---------- */
  function home() {
    if (board) { board.destroy(); board = null; }
    state = { screen: 'HOME' };
    const h = core.historyItems();
    const statusText = x => (x.status === 'clear' ? 'クリア' : x.status === 'interrupted' ? '中断' : '挑戦中');
    app.innerHTML = `<section class="home"><div class="start"><div class="start-in"><h1 class="title"><span class="emoji-icon">👹</span>高校入試対策シリーズ<br>〜合同・相似の証明〜</h1><button class="primary" id="start">▶ スタート！</button><a class="about" href="legal.html">このアプリについて</a></div></div>`
      + `<aside class="history-card"><h2>学習の履歴</h2><div class="history-list">${h.length ? h.map(x => `<div class="history-item"><strong>${Number(x.score) || 0} / ${Number(x.total) || TOTAL}</strong>　${statusText(x)}<br><small>${esc(x.when || '')}</small></div>`).join('') : '<p class="notice">まだ記録はありません。</p>'}</div><hr><button class="ghost danger" id="reset">この端末の記録を消す</button></aside></section>`;
    document.querySelector('#start').onclick = () => begin('normal');
    document.querySelector('#reset').onclick = async () => {
      if (modalOpen()) return;
      const ok = await root.AppModal.confirm('このアプリの記録だけを消します。\nよろしいですか？', { title: '記録を消す？', okLabel: '消す', cancelLabel: 'やめる', tone: 'danger' });
      if (!ok || state.screen !== 'HOME') return;
      core.clearAll(); home();
    };
  }

  /* ---------- QUESTION ---------- */
  function begin(mode, slots) {
    const seed = Date.now() >>> 0;
    try { state = core.newSession(mode, seed, slots); }
    catch (e) { console.error(e); root.AppModal.alert('問題を作れませんでした。ページを読みこみ直してください。', { title: 'お知らせ' }); return; }
    renderQuestion();
  }

  function figure(q, hl) { return R.toSvg(q, hl || [], `fig${state.i}`); }
  function setHighlight(hl) { const w = document.querySelector('.figure-wrap'); const q = state.qs && state.qs[state.i]; if (w && q) w.innerHTML = figure(q, hl); }

  function renderQuestion() {
    if (board) { board.destroy(); board = null; }
    const q = state.qs[state.i], total = state.qs.length;
    const review = state.mode === 'review';
    app.innerHTML = `<section class="screen q-screen">`
      + `<header class="top"><button class="ghost" id="quit">中断</button><b class="q-title"><span class="nw">${review ? '復習　' : ''}課題 ${state.i + 1} / ${total}</span><span class="task-label nw">${esc(q.taskLabel)}</span></b><b class="now-score nw">得点 ${core.score(state)}</b></header>`
      + `<div class="progress" role="progressbar" aria-label="進み具合" aria-valuemin="0" aria-valuemax="${total}" aria-valuenow="${state.i}"><i style="width:${state.i / total * 100}%"></i></div>`
      + `<div class="q-grid">`
      + `<article class="col-left panel"><div class="prompt" id="prompt" tabindex="-1"><p class="rule"><span class="rule-tag">きまり</span>${esc(String(q.rule || '').replace(/^きまり：/, ''))}</p><p class="instruction">${esc(q.instruction)}</p><p>${esc(q.prompt)}</p></div><div class="figure-wrap">${figure(q)}</div>`
      + `<div class="hint-area" id="hintbox" tabindex="0" aria-label="ヒント・解説" aria-live="polite"><p class="hint-empty">ヒントは「ヒント」ボタンで1つずつ開きます。</p></div></article>`
      + `<section class="col-center panel" aria-label="証明のワークスペース"><button type="button" class="skip-tb" id="skip-tb">パーツ置き場へ移る（P キー。置き場から戻るのは W キー）</button><div class="workspace" id="ws"></div><div class="bottom-bar"><div class="status" id="status" role="status" aria-live="polite"></div>`
      + `<div class="actions"><button class="secondary" id="hint">ヒント（1/3）</button><button class="primary" id="submit">決定</button></div></div></section>`
      + `<aside class="col-right panel" id="right" aria-label="パーツ置き場"><h2 class="right-title">パーツ置き場</h2><div class="toolbox" id="tb"></div></aside>`
      + `</div></section>`;
    board = new B.BoardUI({ problem: q, wsEl: document.querySelector('#ws'), tbEl: document.querySelector('#tb'), statusEl: document.querySelector('#status') });
    document.querySelector('#quit').onclick = quit;
    document.querySelector('#hint').onclick = showHint;
    document.querySelector('#submit').onclick = submit;
    document.querySelector('#skip-tb').onclick = () => board && board.focusToolbox();
    // 新しい課題では、問題文へフォーカスを移す（キーボードで続けられるように・見える位置）
    const pr = document.querySelector('#prompt'); if (pr) pr.focus({ preventScroll: true });
    if (root.scrollTo) root.scrollTo(0, 0);
  }

  function addHint(html, n) {
    const box = document.querySelector('#hintbox');
    const empty = box.querySelector('.hint-empty'); if (empty) empty.remove();
    box.insertAdjacentHTML('beforeend', `<div class="hint-step"><span class="hint-step-badge">${n}</span>${html}</div>`);
    // ページ全体は動かさず、ヒント欄の中だけをスクロールする（狭い画面でヒントボタンが見えなくならない）
    box.scrollTop = box.scrollHeight;
  }
  async function showHint() {
    if (modalOpen() || state.locked) return;
    const q = state.qs[state.i];
    if (state.hints < 2) {
      state.hints++;
      addHint(q.hints[state.hints - 1], state.hints);
      setHighlight(q.hintHighlights[state.hints - 1]);
      const hb = document.querySelector('#hint');
      hb.textContent = state.hints === 2 ? 'ヒント（3/3 答え）' : 'ヒント（2/3）';
      hb.classList.toggle('warn-btn', state.hints === 2); // 次は答え。押す前から警告の色
      return;
    }
    const at = state.i, s = state;
    const ok = await root.AppModal.confirm('次のヒントは、完成した証明です。\n見ると、この課題は0点で確定します。', { title: '⚠️ 次のヒントは答えだよ！', okLabel: '答えを見る', cancelLabel: 'やめる', tone: 'warn' });
    if (!ok || state !== s || s.screen !== 'QUESTION' || s.i !== at || s.locked || s.hints !== 2) return;
    const r = core.giveUp(s, board.snapshot());
    addHint('完成した証明は、右の「判定と解説」にあります。', 3);
    showVerdict(r);
  }

  function submit() {
    if (modalOpen() || state.locked) return;
    const snap = board.snapshot();
    const r = core.submit(state, snap);
    if (!r) return;
    if (r.status === 'INCOMPLETE') {
      board.flagBlanks(r.blanks);
      board.say(r.message || '空いているところがあります。', true);
      const st = document.querySelector('#status'); st.classList.remove('flash'); void st.offsetWidth; st.classList.add('flash');
      return;
    }
    showVerdict(r);
  }

  function proofHtml(lines) { return `<div class="proof-text">${lines.map(l => `<div>${esc(l)}</div>`).join('')}</div>`; }

  function showVerdict(r) {
    const q = state.qs[state.i];
    board.setLocked(true);
    if (r.errors) board.showErrors(errorMarks(r, board.snapshot().cards));
    document.querySelector('#hint').disabled = true;
    const sub = document.querySelector('#submit');
    sub.textContent = state.i + 1 === state.qs.length ? '結果を見る' : '次へ';
    sub.id = 'next';
    sub.onclick = () => {
      if (modalOpen()) return;
      if (Date.now() - (state.lockedAt || 0) < NEXT_GUARD_MS) return;
      core.next(state) === 'RESULT' ? result() : renderQuestion();
    };
    state.lockedAt = Date.now();
    const give = r.status === 'GIVE_UP';
    const ok = r.status === 'CORRECT';
    const labels = POINT_LABELS[q.task];
    let html = `<div class="feedback ${ok ? 'good' : 'bad'}"><p class="verdict">${give ? '答えを見たので 0点' : ok ? '○ 正解！' : '× まだ完成していません'}<span class="pts">${r.score} / 2点</span></p>`;
    if (!give) html += `<ul class="point-list">${labels.map((l, k) => `<li><span class="pmark">${r.points[k] ? '○' : '×'}</span>${esc(l)}</li>`).join('')}</ul>`;
    if (r.viewLabels && r.viewLabels.length) html += `<p class="views"><b>つまずいた観点：</b>${r.viewLabels.map(esc).join('・')}</p>`;
    // 同じ一言は1回だけ。最初の3件を出し、残りはたたむ
    const errs = [...new Set((r.errors || []).map(e => e.text))];
    if (errs.length) {
      html += `<ul class="err-list">${errs.slice(0, ERR_SHOW).map(t => `<li>${esc(t)}</li>`).join('')}</ul>`;
      if (errs.length > ERR_SHOW) html += `<details class="err-more"><summary>ほかに ${errs.length - ERR_SHOW} 件</summary><ul class="err-list">${errs.slice(ERR_SHOW).map(t => `<li>${esc(t)}</li>`).join('')}</ul></details>`;
    }
    if (r.notes && r.notes.length) html += `<ul class="note-list">${r.notes.map(n => `<li>${esc(n)}</li>`).join('')}</ul>`;
    html += '</div>';
    html += `<h3>完成した証明</h3>${proofHtml(q.proof)}`;
    if (!give && !ok) html += `<h3>あなたの証明</h3>${proofHtml(Q.proofLines(q, state.answers[state.answers.length - 1].board.cards))}`;
    const right = document.querySelector('#right');
    right.setAttribute('aria-label', '判定と解説');
    right.innerHTML = `<h2 class="right-title">判定と解説</h2><div class="feedback-scroll" tabindex="0">${html}</div>`;
    if (!ok) setHighlight(q.hintHighlights[2]);
    if (ok) confetti(false);
    const top = document.querySelector('.now-score'); if (top) top.textContent = `得点 ${core.score(state)}`;
    board.say(ok ? '正解です。「次へ」で進もう。' : '判定と解説を見てから、「次へ」で進もう。');
    setTimeout(() => { const nx = document.querySelector('#next'); if (nx) nx.focus(); }, NEXT_GUARD_MS);
  }

  async function quit() {
    if (modalOpen()) return;
    const s = state;
    const ok = await root.AppModal.confirm(s.mode === 'normal' ? 'ここまでの記録は「中断」として残ります。' : '復習をやめて、ホームへ戻ります。', { title: 'ホームへ戻る？', okLabel: 'ホームへ戻る', cancelLabel: '続ける' });
    if (!ok || state !== s || s.screen !== 'QUESTION') return;
    core.interrupt(s);
    home();
  }

  /* ---------- RESULT ---------- */
  function result() {
    if (board) { board.destroy(); board = null; }
    state.screen = 'RESULT';
    const fin = core.finish(state);
    const normal = state.mode === 'normal';
    const failures = core.failures(state);
    let message;
    if (normal) message = fin.clear ? CLEAR_MESSAGES[state.seed % CLEAR_MESSAGES.length] : fin.score >= CLEAR_SCORE - 2 ? 'あと少し！ まちがえた課題を復習しよう。' : 'まちがえた課題を復習して、もう一度挑戦しよう。'; // クリアの点は上の行に出す
    else message = failures.length ? 'もう一度、まちがえた課題を直そう。' : '復習できました！ 全部正解です。';
    const mark = a => (a.status === 'GIVE_UP' ? ['×', 'bad', '答えを見た'] : a.score === 2 ? ['○', 'good', ''] : a.score === 1 ? ['△', 'part', ''] : ['×', 'bad', '']);
    const items = state.answers.map((a, i) => {
      const q = state.qs[i];
      const views = a.result.viewLabels && a.result.viewLabels.length ? `<p class="views">つまずいた観点：${a.result.viewLabels.map(esc).join('・')}</p>` : '';
      const [m, tone, note] = mark(a);
      return `<div class="review-item"><div class="review-head"><b><span class="nw">課題${q.task}</span>　<span class="nw">${esc(q.taskLabel)}</span></b><span class="review-mark"><span class="mark-chip ${tone}" aria-label="${tone === 'good' ? '正解' : tone === 'part' ? '一部正解' : '不正解'}">${m}</span>${note ? `<small>${note}</small>` : ''}<span class="nw">${a.score} / 2点</span></span></div>${views}`
        + `<details><summary>あなたの盤面と完成した証明</summary><div class="two-proofs"><div><h4>あなたの盤面</h4>${a.status === 'GIVE_UP' ? '<p>（ヒント3で答えを見ました）</p>' : proofHtml(Q.proofLines(q, a.board.cards))}</div><div><h4>完成した証明</h4>${proofHtml(q.proof)}</div></div></details></div>`;
    }).join('');
    app.innerHTML = `<section class="screen result-screen"><h1 class="result-title">${normal ? '結果' : '復習の結果'}</h1>`
      + `<div class="score" id="result-score" tabindex="-1" role="heading" aria-level="2" aria-label="得点 ${fin.score}点（${fin.total}点中）"><span class="score-num">${fin.score}</span><span class="score-total"> / ${fin.total}点</span></div>`
      + (normal ? `<p class="clear-line">クリアは${CLEAR_SCORE}点以上</p>` : '')
      + `<p class="result-msg">${esc(message)}</p><div class="result-list">${items}</div>`
      + `<div class="result-actions">${failures.length ? '<button class="primary" id="review">まちがいだけ復習</button>' : ''}<button class="secondary" id="again">もう一度</button><button class="secondary" id="home2">ホームへ</button></div></section>`;
    const slots = core.reviewSlots(state);
    document.querySelector('#home2').onclick = home;
    document.querySelector('#again').onclick = () => begin('normal');
    const rv = document.querySelector('#review');
    if (rv) rv.onclick = () => begin('review', slots);
    if (normal && fin.clear) confetti(true);
    // 結果の見出し（得点）へフォーカスを移す（キーボードで進んだときも、ここから読める）
    const sc = document.querySelector('#result-score'); if (sc) sc.focus({ preventScroll: true });
  }

  home();
})(typeof window !== 'undefined' ? window : globalThis);
